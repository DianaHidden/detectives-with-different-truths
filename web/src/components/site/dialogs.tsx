"use client";

// Dialogs of design 09: how to play, invitations, login (email code or personal wallet), account and table setup.
// Real Privy login and the real createTable; nothing here is a demo. Every game action uses the Game Wallet
// (owner decision 2026-12-15): a personal wallet only logs in.
import Image from "next/image";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";

import { useServices, useSession } from "@/app/providers";
import { explainError } from "@/chain/errors";
import { Mode, TIMER } from "@/game/constants";
import { newInviteKey } from "@/game/invite";
import { rememberInvite } from "@/game/invite-memory";

import { Icon } from "./icons";
import styles from "./site.module.css";

type Goal = "home" | "create" | "invite";
type View =
  | { k: "methods" }
  | { k: "email"; error?: string }
  | { k: "code"; email: string; error?: string }
  | { k: "pending"; title: string; tag?: number }
  | { k: "walletMissing"; error?: string }
  | { k: "signedIn" }
  | { k: "account" }
  | { k: "setup" }
  | { k: "rules" }
  | { k: "invite" };

export interface Dialogs {
  rules(): void;
  invite(): void;
  /** Log in; afterwards continue to the goal (home: a short welcome, create: table setup, invite: back to the page). */
  login(goal?: Goal): void;
  /** Create Table: log in first if needed, then the setup with its own confirmation. */
  create(): void;
  account(): void;
}

const DialogsContext = createContext<Dialogs | null>(null);

export function useDialogs(): Dialogs {
  const d = useContext(DialogsContext);
  if (d === null) throw new Error("useDialogs outside DialogsProvider");
  return d;
}

const art = (id: string) => `/assets/${id}.png`;
const WALLET_SUMMARY = "Game Wallet · automatic approvals on Sepolia";

/** What the views need from the provider beyond navigation between views. */
interface Ctx {
  /** A pending view for an async step; its tag lets a late answer check it is still on screen. */
  pending(title: string): number;
  isShowing(tag: number): boolean;
  creating: boolean;
  createError: string | null;
  startCreate(p: { mode: Mode; minutes: number; accusations: 1 | 2 }): void;
}

export function DialogsProvider({ children }: { children: ReactNode }) {
  const { auth, adapter } = useServices();
  const router = useRouter();
  const session = useSession();
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [goal, setGoal] = useState<Goal | null>(null); // a login on its way to this goal
  const [history, setHistory] = useState<View[]>([]);
  const viewRef = useRef<View | null>(null);
  const tags = useRef(0);
  // One table creation at a time, kept above the setup view so closing and reopening cannot start a second one
  //.
  const creatingRef = useRef(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  useEffect(() => {
    viewRef.current = view;
  }, [view]);

  const show = useCallback(
    (v: View, push = false) => {
      if (!ref.current?.open)
        opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setHistory((h) => (push && view !== null ? [...h, view] : h));
      setView(v);
    },
    [view],
  );

  const close = useCallback(() => {
    setView(null);
    setHistory([]);
    setGoal(null);
  }, []);
  /** Steps aside for Privy's own window and comes back once logged in (the goal is kept). */
  const hide = useCallback(() => {
    setView(null);
    setHistory([]);
  }, []);

  // Open and close the native dialog with the view; focus the title, and give focus back to the opener on close.
  useEffect(() => {
    const d = ref.current;
    if (d === null) return;
    if (view !== null && !d.open) d.showModal();
    if (view === null && d.open) {
      d.close();
      opener.current?.focus({ preventScroll: true });
    }
    if (view !== null) d.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
  }, [view]);

  const proceed = useCallback(
    (g: Goal) => {
      setGoal(null);
      if (g === "create") setView({ k: "setup" });
      else if (g === "home") setView({ k: "signedIn" });
      else close();
    },
    [close],
  );

  // A login on its way: continue once the Game Wallet is ready, or offer to try again when it did not come.
  // The session is an external store (Privy), so the dialog follows it here.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (goal === null) return;
    if (session.status === "ready") {
      if (!ref.current?.open) opener.current = null;
      proceed(goal);
    } else if (session.gameWallet === "missing") setView({ k: "walletMissing" });
    else if (session.gameWallet === "creating" && view?.k !== "pending")
      setView({ k: "pending", title: "Preparing your Game Wallet…" });
  }, [goal, session.status, session.gameWallet, proceed, view?.k]);
  // A logout from inside the dialog (no Game Wallet, or the account view) leaves nothing of that login on screen.
  useEffect(() => {
    if (session.status !== "anonymous" || goal !== null) return;
    if (view?.k === "walletMissing" || view?.k === "account" || view?.k === "signedIn" || view?.k === "pending")
      close();
  }, [session.status, goal, view?.k, close]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const api: Dialogs = {
    rules: () => show({ k: "rules" }),
    invite: () => show({ k: "invite" }),
    login: (g = "home") => {
      setGoal(null);
      if (session.status === "ready") return g === "create" ? show({ k: "setup" }) : show({ k: "account" });
      setGoal(g);
      show({ k: "methods" });
    },
    create: () => api.login("create"),
    account: () => show({ k: "account" }),
  };

  const ctx: Ctx = {
    pending: (title) => {
      const tag = ++tags.current;
      const v: View = { k: "pending", title, tag };
      viewRef.current = v; // at once, so even an immediate failure finds its own pending view
      setView(v);
      return tag;
    },
    isShowing: (tag) => viewRef.current?.k === "pending" && viewRef.current.tag === tag,
    creating,
    createError,
    startCreate: ({ mode, minutes, accusations }) => {
      if (creatingRef.current) return;
      creatingRef.current = true;
      setCreating(true);
      setCreateError(null);
      void (async () => {
        let id: bigint | null = null;
        try {
          const k1 = newInviteKey();
          const k2 = newInviteKey();
          id = await adapter.createTable({
            mode,
            timerSeconds: minutes * 60,
            accusations,
            signer1: k1.signer,
            signer2: k2.signer,
          });
          // The table exists from here on: nothing below reports a creation error that would invite a second table
          //.
          rememberInvite(id, 1, k1.key);
          rememberInvite(id, 2, k2.key);
          if (viewRef.current?.k === "setup") close();
          router.push(`/table/${id.toString()}`);
        } catch (e) {
          if (id === null)
            setCreateError(explainError(e)); // nothing was created: a new try is safe
          else setCreateError(`Your table was created. Open it at /table/${id.toString()}.`);
        } finally {
          creatingRef.current = false;
          setCreating(false);
        }
      })();
    },
  };

  // A copy, so an answer still on its way to the earlier visit of that step finds a different view and is dropped.
  const back = history.length > 0 ? () => setView({ ...history[history.length - 1]! }) : null;
  const go = (v: View) => show(v, true);
  /** For answers that arrive later: they apply only while the step that asked is still on screen. */
  const from = (asked: View) => ({
    go: (v: View) => {
      if (viewRef.current === asked) go(v);
    },
    set: (v: View) => {
      if (viewRef.current === asked) setView(v);
    },
  });

  return (
    <DialogsContext.Provider value={api}>
      {children}
      <dialog
        ref={ref}
        className={styles.dialog}
        aria-labelledby="dialog-title"
        onCancel={(e) => {
          e.preventDefault();
          close();
        }}
      >
        {view !== null ? (
          <section className={styles.box}>
            <header className={styles.boxHead}>
              {back !== null && view.k !== "pending" ? (
                <button
                  type="button"
                  className={styles.back}
                  onClick={() => {
                    setHistory((h) => h.slice(0, -1));
                    back();
                  }}
                >
                  <Icon name="back" />
                  Back
                </button>
              ) : (
                <span />
              )}
              <button type="button" className={styles.close} aria-label="Close" onClick={close}>
                <Icon name="close" />
              </button>
            </header>
            <Body
              view={view}
              go={go}
              set={setView}
              late={from}
              close={close}
              hide={hide}
              goal={goal}
              auth={auth}
              ctx={ctx}
            />
          </section>
        ) : null}
      </dialog>
    </DialogsContext.Provider>
  );
}

type AuthLike = ReturnType<typeof useServices>["auth"];

function Title({ children }: { children: ReactNode }) {
  return (
    <h2 id="dialog-title" tabIndex={-1}>
      {children}
    </h2>
  );
}

function Orb({ id }: { id: string }) {
  return (
    <div className={styles.orb}>
      <Image src={art(id)} alt="" width={72} height={72} />
    </div>
  );
}

function Body({
  view,
  go,
  set,
  close,
  hide,
  goal,
  auth,
  ctx,
  late,
}: {
  view: View;
  go: (v: View) => void;
  set: (v: View) => void;
  late: (asked: View) => { go: (v: View) => void; set: (v: View) => void };
  close: () => void;
  hide: () => void;
  goal: Goal | null;
  auth: AuthLike;
  ctx: Ctx;
}) {
  switch (view.k) {
    case "methods":
      return <Methods go={go} hide={hide} goal={goal} auth={auth} />;
    case "email":
      return <EmailStep {...late(view)} auth={auth} error={view.error} />;
    case "code":
      return <CodeStep view={view} go={go} set={set} lateSet={late(view).set} auth={auth} ctx={ctx} />;
    case "pending":
      return (
        <div className={styles.center}>
          <Orb id="item-hourglass" />
          <Title>{view.title}</Title>
          <div role="status" className={styles.status}>
            <span className={styles.wait} />
            This takes a few seconds.
          </div>
        </div>
      );
    case "walletMissing":
      return <WalletMissing auth={auth} error={view.error} set={set} ctx={ctx} close={close} />;
    case "signedIn":
      return (
        <div className={styles.center}>
          <Orb id="item-badge" />
          <Title>You&apos;re signed in</Title>
          <p className={styles.muted}>Choose a game mode when you&apos;re ready to invite your friends.</p>
          <div className={styles.methods}>
            <button type="button" className={`${styles.btn} ${styles.primary}`} onClick={() => set({ k: "setup" })}>
              Set up a table
            </button>
            <button type="button" className={styles.btn} onClick={close}>
              Back to home
            </button>
          </div>
        </div>
      );
    case "account":
      return <Account set={set} close={close} auth={auth} />;
    case "setup":
      return <Setup ctx={ctx} />;
    case "rules":
      return <Rules close={close} />;
    case "invite":
      return (
        <div>
          <Orb id="item-envelope" />
          <Title>Got an invitation?</Title>
          <p className={styles.muted}>
            Open the personal link your friend sent you. It takes you straight to your seat. Log in there to join.
          </p>
          <p className={styles.small}>
            If your link has already been used, ask the host for a new one. Keep it private.
          </p>
          <div className={styles.methods}>
            <button type="button" className={`${styles.btn} ${styles.primary}`} onClick={close}>
              Got it
            </button>
          </div>
        </div>
      );
  }
}

function Methods({
  go,
  hide,
  goal,
  auth,
}: {
  go: (v: View) => void;
  hide: () => void;
  goal: Goal | null;
  auth: AuthLike;
}) {
  const title = goal === "invite" ? "Log in to join" : goal === "create" ? "Log in to play" : "Welcome back";
  return (
    <div>
      <Title>{title}</Title>
      <p className={styles.muted}>
        Log in with email or a personal wallet. Your Game Wallet handles all moves on Sepolia.
      </p>
      <div className={styles.methods}>
        {auth.email !== undefined ? (
          <>
            <button type="button" className={`${styles.btn} ${styles.primary}`} onClick={() => go({ k: "email" })}>
              <Icon name="mail" />
              Continue with email
            </button>
            <button
              type="button"
              className={styles.btn}
              onClick={() => {
                // Privy's wallet window takes over; our dialog steps aside and comes back once logged in.
                hide();
                void auth.loginWithWallet?.();
              }}
            >
              <Icon name="wallet" />
              Log in with a wallet
            </button>
          </>
        ) : (
          <button type="button" className={`${styles.btn} ${styles.primary}`} onClick={() => void auth.login()}>
            Continue as a development account
          </button>
        )}
      </div>
      <p className={styles.small}>
        A personal wallet is only for signing in. Your seat, cards and chat belong to your Game Wallet, which needs no
        approvals and holds only free test ETH.
      </p>
    </div>
  );
}

function EmailStep({
  go,
  set,
  auth,
  error,
}: {
  go: (v: View) => void;
  set: (v: View) => void;
  auth: AuthLike;
  error?: string;
}) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          await auth.email!.sendCode(email.trim());
          go({ k: "code", email: email.trim() });
        } catch {
          set({ k: "email", error: "We couldn't send the code. Check the address and try again in a moment." });
        } finally {
          setBusy(false);
        }
      }}
    >
      <Orb id="item-envelope" />
      <Title>Log in with email</Title>
      <p className={styles.muted}>We&apos;ll send you a one-time code. No password needed.</p>
      <label className={styles.field}>
        Email address
        <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      {error ? (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      ) : null}
      <div className={styles.methods}>
        <button type="submit" className={`${styles.btn} ${styles.primary}`} disabled={busy}>
          {busy ? "Sending…" : "Send code"}
          {busy ? null : <Icon name="next" />}
        </button>
      </div>
    </form>
  );
}

function CodeStep({
  view,
  go,
  set,
  lateSet,
  auth,
  ctx,
}: {
  view: { k: "code"; email: string; error?: string };
  go: (v: View) => void;
  set: (v: View) => void;
  lateSet: (v: View) => void;
  auth: AuthLike;
  ctx: Ctx;
}) {
  const [code, setCode] = useState("");
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        // Waiting is shown before asking; success is driven by the session, a late failure only if still waiting.
        const tag = ctx.pending("Signing in…");
        try {
          await auth.email!.verify(code.trim());
        } catch {
          if (ctx.isShowing(tag))
            set({
              ...view,
              error: "That code didn't work or has expired. Request a new one or choose another way to log in.",
            });
        }
      }}
    >
      <Orb id="item-envelope" />
      <Title>Check your email</Title>
      <p className={styles.muted}>Enter the code we sent to:</p>
      <div className={styles.identity}>
        <Icon name="mail" />
        <strong>{view.email}</strong>
      </div>
      <label className={styles.field}>
        Code
        <input
          inputMode="numeric"
          autoComplete="one-time-code"
          required
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
      </label>
      {view.error ? (
        <p role="alert" className={styles.error}>
          {view.error}
        </p>
      ) : null}
      <div className={styles.methods}>
        <button type="submit" className={`${styles.btn} ${styles.primary}`}>
          Log in
        </button>
      </div>
      <button
        type="button"
        className={styles.flat}
        onClick={async () => {
          try {
            await auth.email!.sendCode(view.email);
            lateSet({ k: "code", email: view.email });
          } catch {
            lateSet({ ...view, error: "We couldn't send a new code. Try again in a moment." });
          }
        }}
      >
        Send a new code
      </button>
      <button type="button" className={styles.flat} onClick={() => go({ k: "methods" })}>
        Other login options
      </button>
    </form>
  );
}

function WalletMissing({
  auth,
  error,
  set,
  ctx,
  close,
}: {
  auth: AuthLike;
  error?: string;
  set: (v: View) => void;
  ctx: Ctx;
  close: () => void;
}) {
  return (
    <div className={styles.center}>
      <Orb id="item-key" />
      <Title>Your Game Wallet isn&apos;t ready</Title>
      <p className={styles.muted}>
        Every move is played from your Game Wallet, so we can&apos;t continue without it. Your seat stays free.
      </p>
      {error ? (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      ) : null}
      <div className={styles.methods}>
        <button
          type="button"
          className={`${styles.btn} ${styles.primary}`}
          onClick={async () => {
            const tag = ctx.pending("Preparing your Game Wallet…");
            try {
              await auth.retryGameWallet?.();
            } catch {
              if (ctx.isShowing(tag))
                set({ k: "walletMissing", error: "It didn't work this time. Try again in a moment." });
            }
          }}
        >
          Try again
        </button>
        <button
          type="button"
          className={styles.btn}
          onClick={() => {
            close(); // the login that was on its way ends here
            void auth.logout();
          }}
        >
          Log out
        </button>
      </div>
    </div>
  );
}

function Account({ set, close, auth }: { set: (v: View) => void; close: () => void; auth: AuthLike }) {
  const session = useSession();
  const viaWallet = session.signedInWith === "wallet";
  return (
    <div>
      <Orb id="item-badge" />
      <Title>Your account</Title>
      <div className={styles.identity}>
        <Icon name={viaWallet ? "wallet" : "mail"} />
        <div>
          <span className={styles.small}>Signed in with</span>
          <strong>{viaWallet ? "Personal Wallet" : (session.displayName ?? "Email")}</strong>
        </div>
      </div>
      <p className={styles.small}>
        {WALLET_SUMMARY}
        {session.address ? ` · ${session.address.slice(0, 6)}…${session.address.slice(-4)}` : ""}
      </p>
      <div className={styles.methods}>
        <button type="button" className={`${styles.btn} ${styles.primary}`} onClick={() => set({ k: "setup" })}>
          Set up a table
        </button>
        <button
          type="button"
          className={styles.btn}
          onClick={() => {
            void auth.logout();
            close();
          }}
        >
          Log out
        </button>
      </div>
    </div>
  );
}

function Setup({ ctx }: { ctx: Ctx }) {
  const [mode, setMode] = useState<Mode>(Mode.Mole);
  const [minutes, setMinutes] = useState<number>(TIMER[Mode.Mole].default / 60);
  const [accusations, setAccusations] = useState<1 | 2>(2);
  const range = TIMER[mode];
  const options = Array.from({ length: (range.max - range.min) / 60 + 1 }, (_, i) => range.min / 60 + i);
  const pick = (m: Mode) => {
    setMode(m);
    setMinutes(TIMER[m].default / 60);
  };
  const mole = mode === Mode.Mole;
  return (
    <div>
      <Title>Set up your table</Title>
      <div className={styles.options} role="group" aria-label="Game mode">
        {[Mode.Mole, Mode.Competition].map((m) => (
          <button key={m} type="button" aria-pressed={mode === m} disabled={ctx.creating} onClick={() => pick(m)}>
            {m === Mode.Mole ? "Mole" : "Competition"}
          </button>
        ))}
      </div>
      <p className={styles.muted}>
        {mole
          ? "One player knows the case. Two matching theories count as an accusation. A wrong match costs one try."
          : "The first correct accusation wins. Make a wrong accusation and you're out."}
      </p>
      <label className={styles.setting}>
        Game time
        <span className={styles.choice}>
          <select value={minutes} disabled={ctx.creating} onChange={(e) => setMinutes(Number(e.target.value))}>
            {options.map((m) => (
              <option key={m} value={m}>
                {m} min
              </option>
            ))}
          </select>
          <Icon name="down" />
        </span>
      </label>
      {mole ? (
        <label className={styles.setting}>
          Accusations
          <span className={styles.choice}>
            <select
              value={accusations}
              disabled={ctx.creating}
              onChange={(e) => setAccusations(Number(e.target.value) as 1 | 2)}
            >
              <option value={1}>1</option>
              <option value={2}>2</option>
            </select>
            <Icon name="down" />
          </span>
        </label>
      ) : null}
      <p className={styles.small}>{WALLET_SUMMARY}</p>
      {ctx.createError ? (
        <p role="alert" className={styles.error}>
          {ctx.createError}
        </p>
      ) : null}
      <div className={styles.methods}>
        <button
          type="button"
          className={`${styles.btn} ${styles.primary}`}
          disabled={ctx.creating}
          onClick={() => ctx.startCreate({ mode, minutes, accusations: mole ? accusations : 2 })}
        >
          {ctx.creating ? "Creating your table…" : "Create table"}
        </button>
      </div>
      <p className={styles.small}>You&apos;ll get two private invite links, one for each friend.</p>
    </div>
  );
}

function Rules({ close }: { close: () => void }) {
  const step = (img: string, title: string, copy: string) => (
    <div className={styles.step}>
      <Image src={art(img)} alt="" width={59} height={59} />
      <div>
        <strong>{title}</strong>
        <p>{copy}</p>
      </div>
    </div>
  );
  return (
    <div>
      <Title>How to play</Title>
      {step(
        "item-envelope",
        "Invite two friends",
        "Each friend gets a separate link. The game starts when all three have joined.",
      )}
      {step(
        "item-clue-paper",
        "Compare clues",
        "You each get four private clues. Exactly one of the twelve is false. You can bluff in chat. Chat is not encrypted.",
      )}
      {step("item-magnifier", "Find the case", "Name the suspect, the tool and the room before time runs out.")}
      <div className={styles.preview}>
        <strong>Competition</strong>
        <p>First correct accusation wins. A wrong one puts you out.</p>
        <strong>Mole</strong>
        <p>One player knows the case and tries to mislead the others. Two matching theories count as an accusation.</p>
      </div>
      <p className={styles.small}>
        <a className={styles.link} href="/how-to-play" target="_blank" rel="noopener noreferrer">
          Read the full rules
        </a>
      </p>
      <div className={styles.methods}>
        <button type="button" className={`${styles.btn} ${styles.primary}`} onClick={close}>
          Got it
        </button>
      </div>
    </div>
  );
}

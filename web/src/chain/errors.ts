// Contract errors in plain words (spec 003 req. 25). Errors carry no data; the name is enough.

/** A revert or wallet error, identified by its error name from the ABI (or a client-side name). */
export class ContractError extends Error {
  constructor(readonly errorName: string) {
    super(errorName);
    this.name = "ContractError";
  }
}

export const GENERIC_ERROR = "Something went wrong on the network. Please try again.";

const MESSAGES: Readonly<Record<string, string>> = {
  WrongState: "That is not possible right now: the table has moved on. The screen will update.",
  WrongMode: "That action belongs to the other game mode.",
  NotSeated: "You are not seated at this table.",
  WalletChanged: "You logged out or switched wallets, so nothing was sent. Try again.",
  BadInvite: "This invite link is not valid any more. Ask the table creator for a new one.",
  ActiveDelegation:
    "A decryption delegation between two players at this table is still active. It must be revoked first.",
  BadTimer: "The timer is outside the allowed range for this mode.",
  BadAccusations: "The number of accusations must be 1 or 2.",
  EmptyInputProof: "The encrypted choice arrived without its proof. Please try again.",
  InputReused: "That encrypted choice was already used. Please choose again.",
  InvalidDetectives: "The table does not have three different players.",
  InvalidKMSSignatures: "The decryption proof was not accepted. The site will try again.",
  InvalidShortString: "The contract rejected a malformed name.",
  StringTooLong: "The contract rejected a name that is too long.",
  NoLeak: "No leaked card was found for that seat.",
  NotFinal: "The reveal is not allowed yet: the end of the game is not final.",
  SeatOutOfRange: "That seat does not exist.",
  SlotOutOfRange: "That clue does not exist.",
  SenderNotAllowedToUseHandle: "Your wallet may not use that encrypted value.",
  ZamaProtocolUnsupported: "This network is not supported. Use Sepolia.",
  UserRejected: "You cancelled the request in your wallet.",
  WrongChain: "Your wallet is on the wrong network. Switch to Sepolia.",
  InsufficientFunds: "Your wallet has no test ETH for the network fee.",
};

export function explainError(error: unknown): string {
  if (error instanceof ContractError) return MESSAGES[error.errorName] ?? GENERIC_ERROR;
  return GENERIC_ERROR;
}

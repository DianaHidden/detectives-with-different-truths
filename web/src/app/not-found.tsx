import Image from "next/image";
import Link from "next/link";

export default function NotFound() {
  return (
    <main className="page narrow" style={{ textAlign: "center" }}>
      <Image src="/assets/item-question.png" alt="" width={160} height={160} />
      <h1>Nothing here</h1>
      <p className="muted">
        This page does not exist. If you followed an invite link, check that you copied all of it.
      </p>
      <Link href="/" className="cta">
        Back to the start
      </Link>
    </main>
  );
}

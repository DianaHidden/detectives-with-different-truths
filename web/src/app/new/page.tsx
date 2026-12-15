import { redirect } from "next/navigation";

// A table is set up in one place only, the Create Table dialog of the landing.
export default function NewTablePage(): never {
  redirect("/");
}

import { redirect } from "next/navigation";
import { currentUser, hasAnyUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function Home() {
  if (await currentUser()) redirect("/rules");
  redirect((await hasAnyUser()) ? "/login" : "/setup");
}

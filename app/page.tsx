import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getCurrentUser, homePathFor } from "@/lib/permissions";

export default function Home() {
  return (
    <Suspense>
      <RedirectToPortal />
    </Suspense>
  );
}

async function RedirectToPortal() {
  const user = await getCurrentUser();
  redirect(user ? homePathFor(user) : "/login");
  return null;
}

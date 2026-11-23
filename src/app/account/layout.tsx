import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth/http";
export const metadata = {
  title: "Личный кабинет",
  robots: { index: false, follow: false },
};
export default async function AccountLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  if (!(await currentUser())) redirect("/login");
  return children;
}

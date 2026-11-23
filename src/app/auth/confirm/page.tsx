import { ConfirmForm } from "@/components/auth/confirm-form";
export const metadata = {
  title: "Подтверждение почты",
  robots: { index: false, follow: false },
  referrer: "no-referrer" as const,
};
export default function Confirm() {
  return (
    <main className="shell flex min-h-[70vh] flex-col items-center justify-center py-12">
      <ConfirmForm />
    </main>
  );
}

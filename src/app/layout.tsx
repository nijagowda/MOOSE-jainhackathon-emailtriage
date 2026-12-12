import type { Metadata } from "next";
import { Toaster } from "sonner";
import "./globals.css";
import { Tour } from "@/components/tour";

export const metadata: Metadata = {
  title: "ResolveIQ — AI email triage and action board",
  description: "ResolveIQ turns customer support email into prioritised, de-duplicated, SLA-tracked tickets.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full">
        {children}
        <Tour />
        <Toaster position="bottom-right" richColors closeButton />
      </body>
    </html>
  );
}

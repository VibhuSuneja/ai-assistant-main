import type { Metadata } from "next";
import "./globals.css";

import { AuthProvider } from "@/context/Authcontext";
import { Navbar } from "@/components/Navbar";

export const metadata: Metadata = {
  title: "AI Assistant",
  description: "An AI assistant for learning and practicing various domains.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`font-sans antialiased`}>
      <body suppressHydrationWarning>
        <AuthProvider>
          <Navbar />
          {children}
        </AuthProvider>
      </body>
    </html>
  );
}

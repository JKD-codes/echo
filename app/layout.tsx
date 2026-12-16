import { Plus_Jakarta_Sans, Instrument_Serif, Geist_Mono } from "next/font/google";
import type { Metadata, Viewport } from "next";
import "./globals.css";
import { AppContextProvider } from "@/context/AppContext";
import { OnboardingWrapper } from "@/components/onboarding-wrapper";
import { AppShell } from "@/components/echo-shell";
import { TransactionsProvider } from "@/lib/use-transactions";
import { THEME_SCRIPT } from "@/lib/theme";

const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-jakarta",
  weight: ["400", "500", "600", "700"],
});
const instrumentSerif = Instrument_Serif({
  subsets: ["latin"],
  variable: "--font-serif",
  weight: "400",
  style: ["normal", "italic"],
});
const geistMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-geist-mono",
});

export const metadata: Metadata = {
  title: "Echo — Your money, in the moment",
  description:
    "A calm, intelligent space for understanding your everyday spending.",
  icons: {
    icon: [{ url: "/icon.svg", type: "image/svg+xml" }],
    apple: "/apple-icon.png",
  },
};

export const viewport: Viewport = {
  colorScheme: "light dark",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f7f6f2" },
    { media: "(prefers-color-scheme: dark)", color: "#06070f" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // The Android app's WebView adds safe-area CSS variables to <html>
    // before React hydrates.
    <html lang="en" className="bg-background" suppressHydrationWarning>
      <head>
        {/* Sets the theme class before first paint (see lib/theme.ts). */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body
        className={`${jakarta.variable} ${instrumentSerif.variable} ${geistMono.variable} antialiased`}
      >
        <AppContextProvider>
          <TransactionsProvider>
            <OnboardingWrapper>
              <AppShell>{children}</AppShell>
            </OnboardingWrapper>
          </TransactionsProvider>
        </AppContextProvider>
      </body>
    </html>
  );
}

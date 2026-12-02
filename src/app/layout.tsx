import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { SiteHeader } from "./site-header";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "MoviePicker",
  description: "Pick something to watch on your streaming services in under a minute.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <SiteHeader />
        {children}
        <footer className="border-t border-zinc-200 px-6 py-4 text-center text-xs text-zinc-500 dark:border-zinc-800">
          Movie data and images from{" "}
          <a href="https://www.themoviedb.org" className="underline">
            TMDB
          </a>
          . This product uses the TMDB API but is not endorsed or certified by TMDB.
          Streaming availability by{" "}
          <a href="https://www.justwatch.com" className="underline">
            JustWatch
          </a>
          .
        </footer>
      </body>
    </html>
  );
}

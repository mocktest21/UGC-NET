import type { Metadata } from "next";
import "./globals.css";
import "./styles/brand.css";
import {Poppins} from "next/font/google";
import StudentOnboardingGate from "@/components/auth/StudentOnboardingGate";
import StudentMobileNav from "@/components/navigation/StudentMobileNav";

const poppins=Poppins({subsets:["latin"],weight:["400","500","600","700","800"],display:"swap",variable:"--font-poppins"});

export const metadata: Metadata = {
  title: "Mock Buddy — A Buddy for Every Attempt.",
  metadataBase: new URL("https://ugc-net-mock-test.vercel.app"),
  icons: {icon: "/brand/favicon.svg", shortcut: "/brand/favicon.svg"},
  openGraph: {title: "Mock Buddy — A Buddy for Every Attempt.", description: "A focused mock-test and previous-year-question practice platform for competitive examinations.", siteName: "Mock Buddy", type:"website"},
  twitter: {card:"summary_large_image", title:"Mock Buddy — A Buddy for Every Attempt.", description:"Practise, analyse and improve with Mock Buddy.", images:["/opengraph-image"]},
  description:
    "A focused mock-test and previous-year-question practice platform for competitive examinations.",
  applicationName: "Mock Buddy",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={poppins.variable}>
      <body><StudentOnboardingGate>{children}</StudentOnboardingGate><StudentMobileNav /></body>
    </html>
  );
}

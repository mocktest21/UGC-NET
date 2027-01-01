import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./styles/brand.css";
import "./styles/pwa.css";
import "./styles/persistent-mobile-header.css";
import PersistentMobileHeader from "@/components/navigation/PersistentMobileHeader";
import PwaProvider from "@/components/pwa/PwaProvider";
import ButtonRipple from "@/components/ui/ButtonRipple";
import ActionToastProvider from "@/components/ui/ActionToasts";
import {Poppins} from "next/font/google";
import StudentOnboardingGate from "@/components/auth/StudentOnboardingGate";
import StudentMobileNav from "@/components/navigation/StudentMobileNav";
import NotificationProvider from "@/components/notifications/NotificationProvider";

const poppins=Poppins({subsets:["latin"],weight:["400","500","600","700","800"],display:"swap",variable:"--font-poppins"});

export const metadata: Metadata = {
  title: "Mock Buddy — A Buddy for Every Attempt.",
  metadataBase: new URL("https://ugc-net-mock-test.vercel.app"),
  icons: {icon: "/brand/favicon.svg", shortcut: "/brand/favicon.svg", apple: "/pwa-icons/apple-180.png"},
  openGraph: {title: "Mock Buddy — A Buddy for Every Attempt.", description: "A focused mock-test and previous-year-question practice platform for competitive examinations.", siteName: "Mock Buddy", type:"website"},
  twitter: {card:"summary_large_image", title:"Mock Buddy — A Buddy for Every Attempt.", description:"Practise, analyse and improve with Mock Buddy.", images:["/opengraph-image"]},
  description:
    "A focused mock-test and previous-year-question practice platform for competitive examinations.",
  // Public marketing pages explicitly opt in via publicMetadata; private workspaces do not.
  robots: { index: false, follow: true },
  applicationName: "Mock Buddy",
  appleWebApp: {capable:true,title:"Mock Buddy",statusBarStyle:"default"},
};

export const viewport: Viewport = {themeColor:"#211b50"};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={poppins.variable}>
      <body><ButtonRipple/><ActionToastProvider><PwaProvider><NotificationProvider><PersistentMobileHeader><StudentOnboardingGate>{children}</StudentOnboardingGate></PersistentMobileHeader><StudentMobileNav /></NotificationProvider></PwaProvider></ActionToastProvider></body>
    </html>
  );
}

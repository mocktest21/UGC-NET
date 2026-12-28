import Link from "next/link";
import BrandLogo from "./BrandLogo";
export function PublicBrandHeader(){return <header className="mb-public-brand-header"><Link href="/" aria-label="Mock Buddy home"><BrandLogo tone="dark"/></Link><Link href="/">Back to Home</Link></header>}
export function PublicBrandFooter(){return <footer className="mb-public-brand-footer"><Link href="/"><BrandLogo tone="white" size="footer"/></Link><span>A Buddy for Every Attempt.</span><nav aria-label="Policies"><Link href="/terms">Terms &amp; Conditions</Link><Link href="/privacy">Privacy Policy</Link><Link href="/contact">Contact Us</Link></nav></footer>}

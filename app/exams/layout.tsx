import Link from "next/link";
import BrandLogo from "@/components/brand/BrandLogo";
import theme from "../styles/design-system.module.css";
import s from "../landing-v2.module.css";
import h from "../landing-header.module.css";
export default function ExamsLayout({children}:{children:React.ReactNode}){
 return <div className={theme.theme+" "+s.home}><header className={h.header}><div className={h.island}><div className={h.top}><Link href="/" aria-label="Mock Buddy home" className={h.logo}><BrandLogo size="nav"/></Link><div className={h.actions}><Link href="/login" className={h.login}>Log in</Link><Link href="/signup" className={h.cta}>Get started</Link></div></div></div></header><main>{children}</main><footer className={s.footer}><div className={s.wrap}><div className={s.footerBottom}><Link href="/">Mock Buddy</Link><Link href="/privacy">Privacy</Link><Link href="/terms">Terms</Link><Link href="/contact">Contact</Link></div></div></footer></div>
}

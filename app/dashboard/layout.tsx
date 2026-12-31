import type {Metadata} from "next";
export const metadata:Metadata={title:"Your dashboard | Mock Buddy",description:"Your selected exam preparation, practice progress and updates.",robots:{index:false,follow:true}};
export default function SectionLayout({children}:{children:React.ReactNode}){return children;}

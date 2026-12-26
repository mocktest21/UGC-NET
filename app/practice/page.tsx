import type {Metadata} from "next";
import PracticeCentre from "./PracticeCentre";

export const metadata:Metadata={title:"Practice Centre | Mock Buddy",description:"Build your test, attempt fixed mocks and practise previous year questions."};

export default function PracticePage(){
 return <PracticeCentre/>;
}

import type {Metadata} from "next";
export const metadata:Metadata={title:"Live Tests | Mock Buddy",description:"View upcoming and active Mock Buddy live tests, recent results and leaderboards."};
import LiveTestsClient from "./LiveTestsClient";

export default function LiveTestPage() {
  return <LiveTestsClient />;
}

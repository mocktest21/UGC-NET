"use client";

import dynamic from "next/dynamic";
import MockMasterLoading from "@/app/components/ui/MockMasterLoading";

const LeaderboardClient = dynamic(() => import("./LeaderboardClient"), { ssr: false, loading: () => <MockMasterLoading title="Loading leaderboard…"/> });

export default function LiveTestLeaderboardPage() {
  return <LeaderboardClient />;
}

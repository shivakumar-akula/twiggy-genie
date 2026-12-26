import { Cockpit } from "./components/Cockpit/Cockpit";
import { EvalsView } from "./components/EvalsView/EvalsView";
import { GroupOrderPage } from "./components/GroupOrder/GroupOrderPage";

export default function App() {
  const path = typeof window !== "undefined" ? window.location.pathname : "/";
  const groupMatch = path.match(/^\/group\/([^/]+)\/?$/);
  if (groupMatch && groupMatch[1]) {
    return <GroupOrderPage token={decodeURIComponent(groupMatch[1])} />;
  }
  if (path === "/evals" || path === "/evals/") {
    return <EvalsView standalone />;
  }
  return <Cockpit />;
}

import { Cockpit } from "./components/Cockpit/Cockpit";
import { GroupOrderPage } from "./components/GroupOrder/GroupOrderPage";

export default function App() {
  const path = typeof window !== "undefined" ? window.location.pathname : "/";
  const groupMatch = path.match(/^\/group\/([^/]+)\/?$/);
  if (groupMatch && groupMatch[1]) {
    return <GroupOrderPage token={decodeURIComponent(groupMatch[1])} />;
  }
  return <Cockpit />;
}

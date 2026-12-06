// src/screens/Settings.tsx — built from node 700:1 (Settings)
import { useSession } from "../session";

function NotificationsRow({ enabled, onToggle }: { enabled: boolean; onToggle: () => void }) {
  return (
    <div data-dt-node="700:3" className="flex w-full items-center justify-between gap-2 px-4 py-3">
      <span data-dt-node="700:4">Notifications</span>
      <button data-dt-node="700:5" role="switch" aria-checked={enabled} onClick={onToggle} className="h-6 w-11 rounded-xl bg-success" />
    </div>
  );
}

function SignOutButton({ onClick }: { onClick: () => void }) {
  return (
    <button data-dt-node="700:6" onClick={onClick} className="flex w-full items-center justify-center rounded-lg bg-danger px-4 py-3 text-white">
      <span data-dt-node="700:7">Sign out</span>
    </button>
  );
}

export function SettingsScreen() {
  const { prefs, togglePush, signOut } = useSession();
  return (
    <main data-dt-node="700:1" className="flex flex-col gap-4 px-4 py-6">
      <h1 data-dt-node="700:2" className="text-2xl font-semibold">Settings</h1>
      <NotificationsRow enabled={prefs.push} onToggle={togglePush} />
      <SignOutButton onClick={signOut} />
    </main>
  );
}

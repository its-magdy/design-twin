// src/pages/Profile.tsx — built from node 510:1 (Profile)
import { useNavigate } from "react-router";
import { useProfile } from "../lib/profile";

export function ProfilePage() {
  const navigate = useNavigate();
  const { name, memberSince, email, phone } = useProfile();
  return (
    <main data-dt-node="510:1" className="flex flex-col gap-6 bg-figma-surface-background px-4 py-6">
      <h1 data-dt-node="510:2" className="text-2xl font-semibold text-figma-text-primary">Profile</h1>
      <section data-dt-node="510:4" className="flex flex-col gap-2 rounded-xl bg-figma-surface-card p-6">
        <div data-dt-node="510:3" className="size-12 rounded-full bg-[#E5E7EB]" />
        <p data-dt-node="510:5" className="text-base text-figma-text-primary">{name}</p>
        <p data-dt-node="510:6" className="text-[13px] leading-5 text-figma-text-secondary">Member since {memberSince}</p>
        <button data-dt-node="510:7" type="button" onClick={() => navigate("/profile/edit")} className="self-start rounded-lg bg-figma-brand-primary px-3 py-1.5">
          <span data-dt-node="510:8" className="text-sm text-figma-text-on-brand">Edit</span>
        </button>
      </section>
      <ul data-dt-node="510:9" className="flex flex-col gap-4">
        <li data-dt-node="510:10" className="text-sm text-figma-text-primary">{email}</li>
        <li data-dt-node="510:11" className="text-sm text-figma-text-primary">{phone}</li>
        {!email && !phone && <li data-dt-node="510:12" className="text-[13px] text-figma-text-secondary">No more details</li>}
      </ul>
    </main>
  );
}

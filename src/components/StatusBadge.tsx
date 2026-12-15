import { PHASE_LABELS, type SubscriptionState } from "@/engine/subscription";

const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });

export function formatDay(date: Date | null | undefined): string {
  return date ? dateFormat.format(date) : "–";
}

const days = (n: number | null) => (n === 1 ? "1 day" : `${n} days`);

// One line saying where a subscription stands.
export function statusText(state: SubscriptionState): string {
  switch (state.phase) {
    case "trial":
      return `Trial, ${days(state.daysLeft)} left`;
    case "active":
      return state.endsAt ? `Active, paid until ${formatDay(state.endsAt)}` : "Active, no end date";
    case "grace":
      return `${state.cause === "trial_ended" ? "Trial ended" : "Payment due"}, stops in ${days(state.daysLeft)}`;
    default:
      return state.cause === "suspended"
        ? "Suspended"
        : state.cause === "cancelled"
          ? "Cancelled"
          : state.cause === "trial_ended"
            ? "Trial expired"
            : "Payment overdue";
  }
}

export function StatusBadge({ state }: { state: SubscriptionState }) {
  const tone = state.phase === "active" ? "allow" : state.phase === "inactive" ? "block" : "preview";
  return <span className={"badge " + tone}>{PHASE_LABELS[state.phase]}</span>;
}

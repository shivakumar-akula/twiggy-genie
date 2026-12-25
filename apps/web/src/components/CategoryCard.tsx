import {
  CakeSlice, ChefHat, Coffee, Cookie, Fish, Flame, Pizza, Salad, Sandwich, Soup, UtensilsCrossed, Wheat,
  type LucideIcon,
} from "lucide-react";

interface CategoryStyle {
  icon: LucideIcon;
  bg: string;
  iconBg: string;
  iconColor: string;
  label: string;
}

function resolveCategoryStyle(cuisineOrName: string): CategoryStyle {
  const s = cuisineOrName.toLowerCase();
  if (s.includes("biryani") || s.includes("pulao") || s.includes("rice")) {
    return { icon: Flame, bg: "from-orange-100 via-amber-50 to-orange-50 dark:from-orange-950/60 dark:via-slate-900 dark:to-amber-950/40", iconBg: "bg-orange-500/15 dark:bg-orange-500/20", iconColor: "text-orange-600 dark:text-orange-400", label: "Biryani" };
  }
  if (s.includes("chikki") || s.includes("cookie") || s.includes("ladoo") || s.includes("halwa") || s.includes("sweet")) {
    return { icon: Cookie, bg: "from-amber-100 via-yellow-50 to-orange-50 dark:from-amber-950/60 dark:via-slate-900 dark:to-yellow-950/30", iconBg: "bg-amber-500/15 dark:bg-amber-500/20", iconColor: "text-amber-700 dark:text-amber-400", label: "Sweets" };
  }
  if (s.includes("dessert") || s.includes("cake") || s.includes("brownie") || s.includes("jamun") || s.includes("ice cream") || s.includes("kheer")) {
    return { icon: CakeSlice, bg: "from-rose-100 via-pink-50 to-amber-50 dark:from-rose-950/55 dark:via-slate-900 dark:to-pink-950/35", iconBg: "bg-rose-500/15 dark:bg-rose-500/20", iconColor: "text-rose-600 dark:text-rose-400", label: "Desserts" };
  }
  if (s.includes("seafood") || s.includes("fish") || s.includes("prawn") || s.includes("crab") || s.includes("shrimp")) {
    return { icon: Fish, bg: "from-sky-100 via-cyan-50 to-blue-50 dark:from-sky-950/60 dark:via-slate-900 dark:to-cyan-950/40", iconBg: "bg-sky-500/15 dark:bg-sky-500/20", iconColor: "text-sky-600 dark:text-sky-400", label: "Seafood" };
  }
  if (s.includes("healthy") || s.includes("salad") || s.includes("bowl") || s.includes("sprout") || s.includes("smoothie")) {
    return { icon: Salad, bg: "from-emerald-100 via-teal-50 to-green-50 dark:from-emerald-950/60 dark:via-slate-900 dark:to-teal-950/40", iconBg: "bg-emerald-500/15 dark:bg-emerald-500/20", iconColor: "text-emerald-600 dark:text-emerald-400", label: "Healthy" };
  }
  if (s.includes("chinese") || s.includes("noodle") || s.includes("manchurian") || s.includes("soup") || s.includes("momo")) {
    return { icon: Soup, bg: "from-red-100 via-orange-50 to-amber-50 dark:from-red-950/55 dark:via-slate-900 dark:to-orange-950/35", iconBg: "bg-red-500/15 dark:bg-red-500/20", iconColor: "text-red-600 dark:text-red-400", label: "Chinese" };
  }
  if (s.includes("south indian") || s.includes("dosa") || s.includes("idli") || s.includes("upma") || s.includes("uttapam") || s.includes("vada")) {
    return { icon: Coffee, bg: "from-lime-100 via-emerald-50 to-amber-50 dark:from-lime-950/50 dark:via-slate-900 dark:to-emerald-950/35", iconBg: "bg-emerald-600/15 dark:bg-emerald-500/20", iconColor: "text-emerald-700 dark:text-emerald-400", label: "South Indian" };
  }
  if (s.includes("street") || s.includes("chaat") || s.includes("samosa") || s.includes("pav") || s.includes("roll") || s.includes("sandwich") || s.includes("dabeli")) {
    return { icon: Sandwich, bg: "from-yellow-100 via-amber-50 to-orange-50 dark:from-yellow-950/55 dark:via-slate-900 dark:to-orange-950/35", iconBg: "bg-amber-500/15 dark:bg-amber-500/20", iconColor: "text-amber-700 dark:text-amber-400", label: "Street Food" };
  }
  if (s.includes("naan") || s.includes("roti") || s.includes("paratha") || s.includes("kulcha")) {
    return { icon: Wheat, bg: "from-amber-100 via-orange-50 to-stone-50 dark:from-amber-950/55 dark:via-slate-900 dark:to-stone-900/40", iconBg: "bg-amber-500/15 dark:bg-amber-500/20", iconColor: "text-amber-700 dark:text-amber-400", label: "Breads" };
  }
  if (s.includes("pizza")) {
    return { icon: Pizza, bg: "from-orange-100 via-red-50 to-amber-50 dark:from-orange-950/60 dark:via-slate-900 dark:to-red-950/40", iconBg: "bg-orange-500/15 dark:bg-orange-500/20", iconColor: "text-orange-600 dark:text-orange-400", label: "Pizza" };
  }
  if (s.includes("north indian") || s.includes("paneer") || s.includes("dal") || s.includes("curry") || s.includes("tikka") || s.includes("chole")) {
    return { icon: ChefHat, bg: "from-orange-100 via-amber-50 to-rose-50 dark:from-orange-950/60 dark:via-slate-900 dark:to-rose-950/35", iconBg: "bg-orange-500/15 dark:bg-orange-500/20", iconColor: "text-orange-600 dark:text-orange-400", label: "North Indian" };
  }
  return { icon: UtensilsCrossed, bg: "from-slate-100 via-stone-50 to-orange-50 dark:from-slate-800/80 dark:via-slate-900 dark:to-orange-950/25", iconBg: "bg-slate-500/15 dark:bg-slate-700/50", iconColor: "text-slate-600 dark:text-slate-300", label: cuisineOrName || "Kitchen" };
}

export function CategoryHeroCard({
  cuisine,
  title,
  compact = false,
  muted = false,
}: {
  cuisine: string;
  title?: string;
  compact?: boolean;
  muted?: boolean;
}) {
  const style = resolveCategoryStyle(title ? `${title} ${cuisine}` : cuisine);
  const Icon = style.icon;

  return (
    <div
      className={`relative flex h-full w-full items-center justify-center overflow-hidden bg-gradient-to-br ${style.bg} ${muted ? "opacity-65 grayscale-[30%]" : ""}`}
      style={{
        backgroundImage: "radial-gradient(circle at 1px 1px, rgba(100,116,139,0.12) 1px, transparent 0)",
        backgroundSize: "16px 16px",
      }}
    >
      <div className={`flex flex-col items-center justify-center gap-1.5 ${compact ? "p-2" : "p-4"}`}>
        <div className={`flex items-center justify-center rounded-2xl ${style.iconBg} ${style.iconColor} ${compact ? "h-10 w-10" : "h-14 w-14 shadow-sm ring-1 ring-black/5 dark:ring-white/10"}`}>
          <Icon className={compact ? "h-5 w-5" : "h-7 w-7"} />
        </div>
        {!compact && (
          <span className="rounded-full bg-white/75 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-600 backdrop-blur-sm dark:bg-slate-900/70 dark:text-slate-300">
            {cuisine || style.label}
          </span>
        )}
      </div>
    </div>
  );
}

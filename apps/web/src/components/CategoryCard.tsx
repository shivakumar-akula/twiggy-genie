import { useState } from "react";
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
    return { icon: Flame, bg: "from-orange-100 via-amber-50 to-orange-50 dark:from-orange-950/70 dark:via-slate-900 dark:to-slate-950", iconBg: "bg-orange-500/15 dark:bg-orange-500/20", iconColor: "text-orange-600 dark:text-orange-300", label: "Biryani" };
  }
  if (s.includes("chikki") || s.includes("cookie") || s.includes("ladoo") || s.includes("halwa") || s.includes("sweet")) {
    return { icon: Cookie, bg: "from-amber-100 via-yellow-50 to-orange-50 dark:from-amber-950/65 dark:via-slate-900 dark:to-slate-950", iconBg: "bg-amber-500/15 dark:bg-amber-500/20", iconColor: "text-amber-700 dark:text-amber-300", label: "Sweets" };
  }
  if (s.includes("dessert") || s.includes("cake") || s.includes("brownie") || s.includes("jamun") || s.includes("custard")) {
    return { icon: CakeSlice, bg: "from-rose-100 via-pink-50 to-amber-50 dark:from-rose-950/60 dark:via-slate-900 dark:to-slate-950", iconBg: "bg-rose-500/15 dark:bg-rose-500/20", iconColor: "text-rose-600 dark:text-rose-300", label: "Desserts" };
  }
  if (s.includes("seafood") || s.includes("fish") || s.includes("prawn") || s.includes("crab")) {
    return { icon: Fish, bg: "from-sky-100 via-cyan-50 to-blue-50 dark:from-sky-950/65 dark:via-slate-900 dark:to-slate-950", iconBg: "bg-sky-500/15 dark:bg-sky-500/20", iconColor: "text-sky-600 dark:text-sky-300", label: "Seafood" };
  }
  if (s.includes("healthy") || s.includes("salad") || s.includes("bowl") || s.includes("sprout")) {
    return { icon: Salad, bg: "from-emerald-100 via-teal-50 to-green-50 dark:from-emerald-950/65 dark:via-slate-900 dark:to-slate-950", iconBg: "bg-emerald-500/15 dark:bg-emerald-500/20", iconColor: "text-emerald-600 dark:text-emerald-300", label: "Healthy" };
  }
  if (s.includes("chinese") || s.includes("noodle") || s.includes("manchurian") || s.includes("soup")) {
    return { icon: Soup, bg: "from-red-100 via-orange-50 to-amber-50 dark:from-red-950/60 dark:via-slate-900 dark:to-slate-950", iconBg: "bg-red-500/15 dark:bg-red-500/20", iconColor: "text-red-600 dark:text-red-300", label: "Chinese" };
  }
  if (s.includes("south indian") || s.includes("dosa") || s.includes("idli") || s.includes("upma") || s.includes("vada")) {
    return { icon: Coffee, bg: "from-lime-100 via-emerald-50 to-amber-50 dark:from-emerald-950/60 dark:via-slate-900 dark:to-slate-950", iconBg: "bg-emerald-600/15 dark:bg-emerald-500/20", iconColor: "text-emerald-700 dark:text-emerald-300", label: "South Indian" };
  }
  if (s.includes("street") || s.includes("chaat") || s.includes("samosa") || s.includes("pav") || s.includes("roll")) {
    return { icon: Sandwich, bg: "from-yellow-100 via-amber-50 to-orange-50 dark:from-amber-950/60 dark:via-slate-900 dark:to-slate-950", iconBg: "bg-amber-500/15 dark:bg-amber-500/20", iconColor: "text-amber-700 dark:text-amber-300", label: "Street Food" };
  }
  if (s.includes("paratha") || s.includes("naan") || s.includes("roti")) {
    return { icon: Wheat, bg: "from-amber-100 via-orange-50 to-stone-50 dark:from-amber-950/60 dark:via-slate-900 dark:to-slate-950", iconBg: "bg-amber-500/15 dark:bg-amber-500/20", iconColor: "text-amber-700 dark:text-amber-300", label: "Breads" };
  }
  if (s.includes("pizza")) {
    return { icon: Pizza, bg: "from-orange-100 via-red-50 to-amber-50 dark:from-orange-950/65 dark:via-slate-900 dark:to-slate-950", iconBg: "bg-orange-500/15 dark:bg-orange-500/20", iconColor: "text-orange-600 dark:text-orange-300", label: "Pizza" };
  }
  if (s.includes("north indian") || s.includes("paneer") || s.includes("dal") || s.includes("curry") || s.includes("tikka")) {
    return { icon: ChefHat, bg: "from-orange-100 via-amber-50 to-rose-50 dark:from-amber-950/60 dark:via-slate-900 dark:to-slate-950", iconBg: "bg-orange-500/15 dark:bg-orange-500/20", iconColor: "text-orange-600 dark:text-orange-300", label: "North Indian" };
  }
  return { icon: UtensilsCrossed, bg: "from-slate-100 via-stone-50 to-orange-50 dark:from-slate-800/80 dark:via-slate-900 dark:to-slate-950", iconBg: "bg-slate-500/15 dark:bg-slate-700/60", iconColor: "text-slate-600 dark:text-slate-300", label: cuisineOrName || "Kitchen" };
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
        backgroundImage: "radial-gradient(circle at 1px 1px, rgba(148,163,184,0.14) 1px, transparent 0)",
        backgroundSize: "16px 16px",
      }}
    >
      <div className={`flex flex-col items-center justify-center gap-1.5 ${compact ? "p-2" : "p-4"}`}>
        <div className={`flex items-center justify-center rounded-2xl ${style.iconBg} ${style.iconColor} ${compact ? "h-10 w-10" : "h-14 w-14 shadow-sm ring-1 ring-black/5 dark:ring-white/10"}`}>
          <Icon className={compact ? "h-5 w-5" : "h-7 w-7"} />
        </div>
        {!compact && (
          <span className="rounded-full bg-white/80 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-700 backdrop-blur-sm dark:bg-slate-900/80 dark:text-slate-200">
            {cuisine || style.label}
          </span>
        )}
      </div>
    </div>
  );
}

/**
 * Renders a verified local /food/* image and smoothly falls back to the
 * dark-mode-safe CategoryHeroCard ONLY if loading ever fails.
 */
export function FoodImage({
  src,
  alt,
  cuisine,
  title,
  compact = false,
  muted = false,
  className = "",
}: {
  src: string;
  alt: string;
  cuisine: string;
  title?: string;
  compact?: boolean;
  muted?: boolean;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return <CategoryHeroCard cuisine={cuisine} title={title} compact={compact} muted={muted} />;
  }
  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      onError={() => setFailed(true)}
      className={`h-full w-full object-cover ${muted ? "grayscale-[45%] opacity-80" : ""} ${className}`}
    />
  );
}

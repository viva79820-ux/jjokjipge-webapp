import {
  BriefcaseBusiness,
  CalendarDays,
  Compass,
  FileText,
  Heart,
  Leaf,
  ListChecks,
  MessageCircle,
  Route,
  Users,
  Wallet,
} from "lucide-react";
import { createElement } from "react";

const newyear = [CalendarDays, Wallet, BriefcaseBusiness, Users, ListChecks];
const traditional = [Leaf, BriefcaseBusiness, Wallet, FileText, Compass];
const relationship = [Heart, CalendarDays, MessageCircle, ListChecks, Route];

export function ChapterIcon({
  productSlug,
  index,
}: {
  productSlug: string;
  index: number;
}) {
  const icons =
    productSlug === "newyear"
      ? newyear
      : productSlug === "traditional-saju"
        ? traditional
        : relationship;
  return createElement(icons[index] ?? FileText, {
    size: 20,
    "aria-hidden": true,
    className: "shrink-0 text-brand",
  });
}

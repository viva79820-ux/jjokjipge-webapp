import { ClassBrowseNavView } from "@/components/classes/class-tabs";
import {
  ClassListSkeleton,
  ClassPageIntro,
} from "@/components/classes/list-skeleton";

export default function Loading() {
  return (
    <div className="space-y-7 wrap-anywhere">
      <ClassPageIntro />
      <ClassBrowseNavView type="" field="" />
      <ClassListSkeleton />
    </div>
  );
}

import { Star } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  formatReviewDate,
  reviewTarget,
  type AdminReviewListItem,
  type ReviewListItem,
} from "@/lib/reviews/rules";

export function ReviewStars({ rating }: { rating: number }) {
  return (
    <span
      className="inline-flex items-center gap-0.5 text-pink"
      aria-label={`별점 5점 중 ${rating}점`}
    >
      {Array.from({ length: 5 }, (_, index) => (
        <Star
          key={index}
          size={17}
          fill={index < rating ? "currentColor" : "none"}
          aria-hidden="true"
        />
      ))}
    </span>
  );
}

type ReviewCardProps =
  | { review: ReviewListItem; admin?: false }
  | { review: AdminReviewListItem; admin: true; controls: React.ReactNode };

export function ReviewCard(props: ReviewCardProps) {
  const { review } = props;
  const target = reviewTarget(review);
  const author = props.admin
    ? props.review.author_name
    : props.review.author_name_masked;
  return (
    <article
      data-review-card={review.id}
      className="min-w-0 space-y-3 rounded-card border border-border bg-surface p-3 @3xl/app:p-4"
    >
      {review.point_rewarded === true ? (
        <div className="flex min-w-0 flex-wrap">
          <Badge>포인트 지급</Badge>
        </div>
      ) : null}
      <header className="flex min-w-0 flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Badge>{target.kind}</Badge>
            <h2 className="text-subtitle font-bold wrap-anywhere">
              {target.name}
            </h2>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
            <ReviewStars rating={review.rating} />
            <span className="text-caption wrap-anywhere text-muted">
              {author}
            </span>
          </div>
        </div>
        {props.admin ? (
          <Badge tone={props.review.is_published ? "brand" : "soft"}>
            {props.review.is_published ? "공개" : "숨김"}
          </Badge>
        ) : null}
      </header>
      <p className="whitespace-pre-wrap text-body wrap-anywhere">
        {review.body}
      </p>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <time dateTime={review.created_at} className="text-caption text-muted">
          {formatReviewDate(review.created_at)}
        </time>
        {props.admin ? props.controls : null}
      </div>
    </article>
  );
}

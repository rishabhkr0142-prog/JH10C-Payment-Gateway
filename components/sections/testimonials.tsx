import { Reveal } from "@/components/ui/reveal";
import { Section, SectionHeading } from "@/components/ui/section";
import type { PublicReview } from "@/lib/types";

/**
 * Approved merchant reviews from the `reviews` collection.
 * Hidden completely when there are 0 approved reviews (no fake placeholders).
 */

function Stars({ rating }: { rating: number }) {
  return (
    <div className="flex items-center gap-0.5" aria-label={`${rating} out of 5 stars`}>
      {Array.from({ length: 5 }).map((_, index) => (
        <svg
          key={index}
          viewBox="0 0 24 24"
          className={index < rating ? "h-3 w-3 text-accent-fg" : "h-3 w-3 text-line-strong"}
          fill="currentColor"
          aria-hidden="true"
        >
          <path d="m12 2.6 2.9 5.9 6.5.95-4.7 4.58 1.11 6.47L12 17.44 6.19 20.5 7.3 14.03 2.6 9.45l6.5-.95L12 2.6Z" />
        </svg>
      ))}
    </div>
  );
}

export function TestimonialsSection({ reviews }: { reviews: PublicReview[] }) {
  if (reviews.length === 0) return null;

  return (
    <Section id="reviews" className="scroll-mt-24 border-t border-line">
      <SectionHeading
        id="reviews"
        eyebrow="Merchant Reviews"
        title="Verified feedback from real merchants."
        lead="Submitted only by merchants with at least one real paid order and approved after moderation."
      />

      <ul className="mt-10 grid gap-4 sm:mt-12 sm:grid-cols-2 lg:grid-cols-3">
        {reviews.slice(0, 6).map((review, index) => (
          <Reveal as="li" key={review.id} delay={index * 60} className="h-full">
            <figure className="card card-interactive flex h-full flex-col p-5 sm:p-6">
              <Stars rating={review.rating} />
              <blockquote className="mt-3.5 flex-1 text-[13.5px] leading-relaxed text-fg-muted">
                <p>{review.text}</p>
              </blockquote>
              <figcaption className="mt-5 flex items-center gap-2.5 border-t border-line-soft pt-4">
                <span
                  aria-hidden="true"
                  className="grid h-8 w-8 place-items-center rounded-full border border-line bg-accent-soft font-mono text-[11px] font-medium text-accent-fg"
                >
                  {review.authorName.slice(0, 1).toUpperCase()}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-[13px] font-medium text-fg">
                    {review.authorName}
                  </span>
                  <span className="block truncate font-mono text-[10.5px] text-fg-subtle">
                    Verified merchant
                  </span>
                </span>
              </figcaption>
            </figure>
          </Reveal>
        ))}
      </ul>
    </Section>
  );
}

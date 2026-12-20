/** A grey block in the shape of the content that is coming. Static: no pulse or shimmer (motion budget). */
export function Skeleton({ className = "" }: { className?: string }) {
  return <div aria-hidden className={`rounded-md bg-slate-200/70 ${className}`} />;
}

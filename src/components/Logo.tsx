export function Logo({ size = 56 }: { size?: number }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src="/icons/icon-192.png" alt="" width={size} height={size} className="rounded-[22%] shadow-card" />;
}

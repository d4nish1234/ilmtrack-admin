/** The brand mark and name, as in the app's header. */
export default function Logo({ size = 'md' }: { size?: 'md' | 'lg' }) {
  const box = size === 'lg' ? 'h-10 w-10 rounded-[10px] text-lg' : 'h-8 w-8 rounded-lg text-sm';
  return (
    <span className="flex items-center gap-2.5 font-semibold">
      <span aria-hidden="true" className={`flex items-center justify-center bg-brand font-bold text-white ${box}`}>
        i
      </span>
      <span className={size === 'lg' ? 'text-lg' : ''}>ilmTrack</span>
    </span>
  );
}

const CSS = `
.co-bd{position:fixed;top:0;right:0;bottom:0;left:0;z-index:0;overflow:hidden;pointer-events:none;background:var(--bg)}
@media(min-width:768px){.co-bd{left:15rem}}
@keyframes co-rise{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:translateY(0)}}
.co-rise{animation:co-rise .3s ease both}
@media (prefers-reduced-motion: reduce){.co-rise{animation:none}}
`;

export function ApplyBackdrop({ image, intense }: { image?: string; intense: boolean }) {
  void image;
  void intense;
  return (
    <div aria-hidden className="co-bd">
      <style>{CSS}</style>
    </div>
  );
}

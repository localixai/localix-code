/** Each kind of place as a few lines: enough to know it by its shape. */
const SHAPES = {
  mac: (
    <>
      <rect x="1" y="1" width="118" height="74" rx="7" />
      <path d="M36 1v74M8 9h.01M14 9h.01M20 9h.01M9 24h18M9 33h14M9 42h17M48 24h42M48 33h56M48 42h34" />
      <rect x="47" y="56" width="64" height="12" rx="4" />
    </>
  ),
  code: (
    <>
      <rect x="1" y="1" width="118" height="74" rx="7" />
      <path d="M12 1v74M78 1v74M21 14h24M27 23h36M27 32h22M27 41h40M21 50h16M21 59h30M86 14h24M86 23h18" />
      <rect x="85" y="56" width="28" height="12" rx="4" />
    </>
  ),
  chrome: (
    <>
      <rect x="1" y="1" width="118" height="74" rx="7" />
      <path d="M1 18h118M78 18v57M10 10h26M12 32h40M12 42h54M12 51h46M12 60h52M86 30h24M86 39h18" />
      <rect x="85" y="56" width="28" height="12" rx="4" />
    </>
  ),
  notes: (
    <>
      <rect x="1" y="1" width="118" height="74" rx="7" />
      <path d="M78 1v74M12 15h30M12 28h52M12 37h44M12 46h50M86 14h24M86 23h18M34 59l12 6M34 59l15-3" />
      <circle cx="31" cy="59" r="3" />
      <circle cx="49" cy="66" r="3" />
      <circle cx="52" cy="55" r="3" />
      <rect x="85" y="56" width="28" height="12" rx="4" />
    </>
  ),
  design: (
    <>
      <rect x="1" y="1" width="118" height="74" rx="7" />
      <path d="M17 1v74M8 12h.01M8 20h.01M8 28h.01M8 36h.01M29 24h12M29 31h8M59 24h8M29 55h14" />
      <rect x="24" y="14" width="24" height="48" rx="3" />
      <rect x="54" y="14" width="20" height="26" rx="3" />
      <rect x="82" y="12" width="30" height="54" rx="4" />
      <path d="M87 21h16M87 29h20M87 37h12" />
      <rect x="86" y="51" width="22" height="10" rx="3.5" />
    </>
  ),
  phone: (
    <>
      <rect x="41" y="1" width="38" height="74" rx="8" />
      <path d="M55 70h10M49 14h16M49 23h22M49 32h18" />
      <rect x="47" y="50" width="26" height="12" rx="4" />
    </>
  ),
  web: (
    <>
      <rect x="1" y="1" width="118" height="74" rx="7" />
      <path d="M1 18h118M8 10h.01M14 10h.01M20 10h.01M24 32h72M24 41h54" />
      <rect x="32" y="5" width="56" height="9" rx="4.5" />
      <rect x="24" y="56" width="72" height="12" rx="4" />
    </>
  ),
};

export type Shape = keyof typeof SHAPES;

export function Drawing({ shape }: { shape: Shape }) {
  return (
    <svg className="links-shape" viewBox="0 0 120 76" aria-hidden="true">
      {SHAPES[shape]}
    </svg>
  );
}

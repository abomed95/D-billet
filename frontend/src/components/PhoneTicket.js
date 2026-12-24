import { TrainFront } from 'lucide-react';

// A fixed pattern that only looks like a QR code: it must not scan.
const CELLS = Array.from({ length: 13 * 13 }, (_, i) => (i * 7 + ((i / 13) | 0) * 5 + (i % 5) * 3) % 4 < 2);
const inFinder = (x, y) => (x < 5 && y < 5) || (x > 7 && y < 5) || (x < 5 && y > 7);
const Finder = ({ x, y }) => <path fillRule="evenodd" d={`M${x} ${y}h4v4h-4zM${x + 0.7} ${y + 0.7}v2.6h2.6v-2.6zM${x + 1.3} ${y + 1.3}h1.4v1.4h-1.4z`} />;

/** Illustration of a ticket on a phone, for "Comment ça marche". */
const PhoneTicket = () => (
  <div role="img" aria-label="Exemple de billet D-BILLET affiché sur un téléphone" className="mx-auto w-[270px] rounded-[2.4rem] border-[9px] border-[#2C2C2E] bg-background p-3 shadow-[0_40px_60px_-30px_rgba(0,0,0,0.5)]">
    <div aria-hidden="true">
      <div className="mx-auto mb-4 h-1.5 w-16 rounded-full bg-white/20" />
      <div className="overflow-hidden rounded-2xl bg-card">
        <div className="bg-train p-4 text-primary-foreground">
          <p className="flex items-center gap-1.5 text-xs font-semibold"><TrainFront size={14} /> Train</p>
          <p className="mt-1.5 text-lg font-extrabold leading-tight">Djibouti<br />Ali Sabieh</p>
        </div>
        <div className="grid grid-cols-2 gap-3 p-4 text-xs">
          <p className="text-muted-foreground">Voyageur<span className="block text-sm font-bold text-foreground">Votre nom</span></p>
          <p className="text-muted-foreground">Billet<span className="mt-0.5 block w-fit rounded-full bg-success/10 px-2 py-0.5 font-bold text-success">Exemple</span></p>
        </div>
        <div className="perforation"><i /><i /></div>
        <svg viewBox="0 0 13 13" className="mx-auto mb-5 mt-1 w-40 rounded-lg bg-white p-2.5 text-navy" fill="currentColor">
          {CELLS.map((on, i) => {
            const x = i % 13;
            const y = (i / 13) | 0;
            return on && !inFinder(x, y) ? <rect key={i} x={x} y={y} width="1.02" height="1.02" /> : null;
          })}
          <Finder x={0} y={0} /><Finder x={9} y={0} /><Finder x={0} y={9} />
        </svg>
      </div>
      <div className="mx-auto mt-4 h-1 w-24 rounded-full bg-white/20" />
    </div>
  </div>
);

export default PhoneTicket;

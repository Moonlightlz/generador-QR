import { AlertTriangle } from 'lucide-react';
import { cn } from '../lib/utils';
import { BARCODE_FORMATS, type BarcodeFormat } from '../lib/barcode';

const inputCls =
  'w-full border-2 border-neutral-900 p-3 font-mono text-sm focus:outline-none bg-neutral-50 focus:bg-white placeholder:text-neutral-300';
const labelCls = 'block text-[10px] font-black text-neutral-400 mb-1 uppercase tracking-widest';

const PLACEHOLDERS: Record<BarcodeFormat, string> = {
  code128: 'ABC-12345',
  ean13: '750100012345',
  ean8: '9638507',
  upca: '01234567890',
  code39: 'PEDIDO 42',
  itf: '00123456789012',
};

interface Props {
  format: BarcodeFormat;
  value: string;
  error: string | null;
  onFormatChange: (f: BarcodeFormat) => void;
  onValueChange: (v: string) => void;
}

export default function BarcodeForm({ format, value, error, onFormatChange, onValueChange }: Props) {
  const active = BARCODE_FORMATS.find((f) => f.format === format)!;

  return (
    <section className="bg-white border-2 border-neutral-900 p-6 shadow-[6px_6px_0px_0px_rgba(0,0,0,1)]">
      <div className="flex items-center gap-2 mb-4">
        <div className="w-3 h-3 bg-blue-600 rounded-full shrink-0"></div>
        <h2 className="text-xs font-black uppercase tracking-widest">Contenido del código de barras</h2>
      </div>

      <label className={labelCls}>Simbología</label>
      <div className="grid grid-cols-3 border-2 border-neutral-900 mb-2 bg-neutral-100">
        {BARCODE_FORMATS.map(({ format: f, label }, i) => (
          <button
            key={f}
            onClick={() => onFormatChange(f)}
            className={cn(
              'py-2 px-1 font-mono text-[9px] font-black uppercase tracking-tight transition-colors',
              i % 3 > 0 && 'border-l-2 border-neutral-900',
              i >= 3 && 'border-t-2 border-neutral-900',
              format === f ? 'bg-neutral-900 text-white' : 'text-neutral-500 hover:text-neutral-900 hover:bg-neutral-50',
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <p className="text-[10px] font-bold text-neutral-400 uppercase tracking-wide mb-5">{active.hint}</p>

      <div>
        <label className={labelCls}>Valor a codificar</label>
        <input
          type="text"
          value={value}
          onChange={(e) => onValueChange(e.target.value)}
          placeholder={PLACEHOLDERS[format]}
          inputMode={format === 'code128' || format === 'code39' ? 'text' : 'numeric'}
          className={cn(inputCls, error && 'border-red-600 bg-red-50/50')}
        />
      </div>

      {error && (
        <div className="mt-3 flex items-start gap-2 bg-red-50 border-2 border-red-600 p-3">
          <AlertTriangle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
          <p className="text-xs font-bold text-red-800">{error}</p>
        </div>
      )}
    </section>
  );
}

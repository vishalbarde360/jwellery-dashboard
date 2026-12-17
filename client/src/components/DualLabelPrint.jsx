import LabelCard from './LabelCard';

const LABEL_W = 50;
const LABEL_H = 25;

export default function DualLabelPrint({ items, shop, categories }) {
  const rows = [];
  for (let index = 0; index < items.length; index += 2) rows.push(items.slice(index, index + 2));

  const printCss = `
    @page { size: 100mm 25mm; margin: 0; }
    @media print {
      #dual-labels { display: block !important; width: 100mm !important; margin: 0 !important; padding: 0 !important; }
      #dual-labels .dual-row {
        display: flex !important;
        width: 100mm !important;
        height: 25mm !important;
        margin: 0 !important;
        padding: 0 !important;
        overflow: hidden !important;
        break-inside: avoid !important;
        page-break-inside: avoid !important;
        break-after: page;
        page-break-after: always;
      }
      #dual-labels .dual-row:last-child { break-after: auto; page-break-after: auto; }
      #dual-labels .dual-slot { display: block !important; flex: 0 0 50mm !important; width: 50mm !important; height: 25mm !important; margin: 0 !important; padding: 0 !important; overflow: hidden !important; }
      #dual-labels .dual-slot .label { align-items: center !important; width: 50mm !important; height: 25mm !important; min-width: 50mm !important; max-width: 50mm !important; margin: 0 !important; padding-left: 2mm !important; padding-right: 2mm !important; text-align: center !important; break-after: auto !important; page-break-after: auto !important; }
      #dual-labels .dual-slot .label > div { width: 100% !important; text-align: center !important; }
      #dual-labels .dual-slot .label * { break-after: auto !important; page-break-after: auto !important; }
      #dual-labels .dual-blank { visibility: hidden !important; }
    }
  `;

  return (
    <>
      <style>{printCss}</style>
      <div id="dual-labels" className="hidden">
        {rows.map((row, rowIndex) => (
          <div className="dual-row flex h-[25mm] w-[100mm] overflow-hidden" key={`row-${rowIndex}`}>
            {row.map((item, slotIndex) => (
              <div className="dual-slot h-[25mm] w-[50mm] shrink-0 overflow-hidden" key={`${item._id}-${rowIndex}-${slotIndex}`}>
                <LabelCard shop={shop} name={item.name} purity={item.metal === 'artificial' || /^ART-/i.test(String(item.sku || '')) ? 'Artificial' : item.purity || ''} netWeight={item.netWeight} sku={item.sku} barcode={item.barcode} category={item.category} attrs={item.attrs} categories={categories} artificial={item.metal === 'artificial' || /^ART-/i.test(String(item.sku || ''))} />
              </div>
            ))}
            {row.length === 1 && <div className="dual-slot dual-blank h-[25mm] w-[50mm] shrink-0" aria-hidden="true" />}
          </div>
        ))}
      </div>
    </>
  );
}

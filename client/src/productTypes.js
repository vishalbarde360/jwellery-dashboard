// Kept shared by product registration and purchase entry so their SKU type codes stay aligned.
export const SILVER_TYPES = [
  { key: 'payal', label: 'Payal', subs: ['Khushboo Payal', 'Patta Payal', 'Paijep', 'Chain Payal', 'S Payal', 'SR Payal', 'Kolhapuri Payal', 'B Payal', 'Antique Payal'] },
  { key: 'bichhi', label: 'Bichii' },
  { key: 'jodawa', label: 'Jodawa' },
  { key: 'ring', label: 'Ring', subs: ['Gents', 'Ladies', 'B Ring'] },
  { key: 'kardan', label: 'Kardan', subs: ['Double Kunda', '3 Kunda', 'Full Kamar'] },
  { key: 'aakada', label: 'Aakada' },
  { key: 'necklace', label: 'Necklace' },
  { key: 'kangan_chuddi', label: 'Kangan / Chuddi' },
  { key: 'chain', label: 'Chain', subs: ['Gents', 'Ladies'] },
  { key: 'bracelet', label: 'Bracelet', subs: ['Gents', 'Ladies'] },
  { key: 'kadda', label: 'Kadda' },
  { key: 'kadhali', label: 'Kadhali' },
];

export const GOLD_TYPES = [
  { key: 'ring', label: 'Ring', subs: ['Gents', 'Ladies'] },
  { key: 'necklace', label: 'Necklace' },
  { key: 'pendant', label: 'Pendant', subs: ['Chain Pendant'] },
  { key: 'earring', label: 'Earring', subs: ['Jhumka', 'Tops', 'Sui Dhaga', 'Kaan Chain', 'Zhale'] },
  { key: 'mang_tikka', label: 'Mang Tikka' },
  { key: 'bangle', label: 'Bangle' },
  { key: 'long_mangalsutra', label: 'Long Mangalsutra' },
  { key: 'short_mangalsutra', label: 'Short Mangalsutra' },
  { key: 'ms_patta', label: 'MS Patta' },
  { key: 'mani', label: 'Mani', subs: ['C Cut', 'S Mani', 'Football Mani', 'Piteu Mani (20)', 'Piteu (16)', 'Piteu (30)', 'Piteu (24)', 'Dor Mani', 'Pipe Mani'] },
  { key: 'chain', label: 'Chain', subs: ['Gents', 'Ladies'] },
  { key: 'choker', label: 'Choker' },
  { key: 'rani_haar', label: 'Rani Haar' },
  { key: 'nose_pin', label: 'Nose Pin' },
  { key: 'kada', label: 'Kaada' },
  { key: 'bracelet', label: 'Bracelet' },
  { key: 'nose_ring', label: 'Nose Ring (Nath)' },
  { key: 'antique', label: 'Antique Jewelry' },
  { key: 'template', label: 'Template Jewelry' },
];

export const productTypesForMetal = (metal) => (metal === 'silver' ? SILVER_TYPES : GOLD_TYPES);

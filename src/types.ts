export interface BoothMusicItem {
  id: string;
  title: string;
  price: string;
  numericPrice: number;
  isFree: boolean;
  shopName: string;
  shopUrl: string;
  itemUrl: string;
  thumbnailUrl?: string;
  category: string;
}

export interface BoothItemDetail {
  url: string;
  title: string;
  price: string;
  shopName: string;
  descriptionSnippet: string;
  hasOffVocal: boolean;
  audioFormats: string[];
  commercialUse: "Allowed" | "Prohibited" | "Conditional" | "CheckDescription";
  streamingUse: "Allowed" | "Prohibited" | "CheckDescription";
  creditRequirement: "Required" | "Optional" | "NotMentioned";
  termsClues: string[];
  summary: string;
  recommendation: string;
}

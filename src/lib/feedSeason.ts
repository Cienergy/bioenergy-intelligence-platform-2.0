import type { FeedId } from "./feedCatalog";

/** Harvest windows for residue availability. Pending state and district verification. */
export type HarvestWindow = {
  id: FeedId;
  label: string;
  window: string;
  note: string;
};

const NORTH_PADDY = "Oct – Nov";
const DEFAULT_PADDY = "Oct – Dec";

export function harvestWindow(id: FeedId, state: string | null | undefined): HarvestWindow {
  const north = /punjab|haryana|uttar pradesh|uttarakhand/i.test(state || "");
  switch (id) {
    case "paddy":
      return { id, label: "Rice/Paddy Straw", window: north ? NORTH_PADDY : DEFAULT_PADDY, note: "Kharif harvest" };
    case "wheat":
      return { id, label: "Wheat straw", window: "Mar – Apr", note: "Rabi harvest" };
    case "maize":
      return { id, label: "Maize stover", window: north ? "Sep – Oct" : "Sep – Nov", note: "Kharif harvest" };
    case "cane":
      return { id, label: "Cane trash", window: "Nov – Mar", note: "Crushing season" };
    case "pressmud":
      return { id, label: "Press mud", window: "Dec – Apr", note: "Mill crushing season" };
    case "bagasse":
      return { id, label: "Bagasse", window: "Nov – Apr", note: "Mill crushing season" };
    case "mustard":
      return { id, label: "Mustard stalk", window: "Feb – Mar", note: "Rabi harvest" };
    case "cotton":
      return { id, label: "Cotton stalk", window: "Oct – Jan", note: "Picking season" };
    case "soybean":
      return { id, label: "Soybean residue", window: "Sep – Oct", note: "Kharif harvest" };
    case "napier":
      return { id, label: "Napier grass", window: "Year round", note: "Cut through the year after establishment" };
    case "sawdust":
      return { id, label: "Sawdust", window: "Year round", note: "Mill residue" };
    case "ofmsw":
      return { id, label: "Organic MSW", window: "Year round", note: "Daily collection" };
    default:
      return { id, label: id, window: "—", note: "Harvest window not listed" };
  }
}

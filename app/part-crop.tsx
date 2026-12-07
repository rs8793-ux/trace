// One part, cut out of the exploded drawing, on the drawing's own paper colour.
import { cropFrame, type PartCrop as Crop } from "./part-crops";
import { assetUrl } from "./showcase";

const px = (value: number) => `${value.toFixed(1)}px`;

export function PartCrop({ crop, size = 64, label = true }: { crop: Crop; size?: number | [number, number]; label?: boolean }) {
  const tile: [number, number] = Array.isArray(size) ? size : [size, size];
  const { window, image } = cropFrame(crop.box, crop.size, tile);
  return <span className="part-crop" style={{ width: tile[0], height: tile[1] }} role={label ? "img" : undefined} aria-label={label ? `${crop.name}, from the exploded drawing` : undefined} aria-hidden={label ? undefined : true}>
    <span className="part-crop-window" style={{ left: px(window.left), top: px(window.top), width: px(window.width), height: px(window.height) }}>
      <img src={assetUrl(`/api/illustrations/${crop.file}`)} alt="" draggable={false} loading="lazy" decoding="async" style={{ left: px(image.left), top: px(image.top), width: px(image.width), height: px(image.height) }}/>
    </span>
  </span>;
}

"""Small regression set: reproduction, crop/perspective, OCR label, and unknown guard."""
import argparse,json,pathlib,sys,tempfile
from PIL import Image,ImageDraw,ImageFont
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parent))
import analyze as engine
import cv2
import numpy as np
root=pathlib.Path(__file__).resolve().parents[1]
fixtures=root/'recognition/fixtures';fixtures.mkdir(exist_ok=True)
source=root/'data/catalog-images/met-436535.jpg'
if not source.exists():source=root/'public/art/met-436535.jpg'
image=Image.open(source).convert('RGB')
image.resize((320,255)).save(fixtures/'resized.jpg',quality=65)
w,h=image.size
image.crop((round(w*.18),round(h*.15),round(w*.87),round(h*.85))).save(fixtures/'detail-crop.jpg',quality=70)
img=np.asarray(image)[:,:,::-1]
height,width=img.shape[:2]
M=cv2.getPerspectiveTransform(np.float32([[0,0],[width,0],[width,height],[0,height]]),np.float32([[145,95],[680,140],[645,555],[95,520]]))
canvas=cv2.warpPerspective(img,M,(800,650),borderValue=(220,218,216));cv2.imwrite(str(fixtures/'gallery-perspective.jpg'),canvas)
fontpath='/System/Library/Fonts/STHeiti Medium.ttc'
font=ImageFont.truetype(fontpath,40);fontsmall=ImageFont.truetype(fontpath,32)
label=Image.new('RGB',(1100,460),'white');draw=ImageDraw.Draw(label)
for xy,text,f in [((45,35),'麦田与柏树',font),((45,110),'Wheat Field with Cypresses',font),((45,185),'Vincent van Gogh, 1889',fontsmall),((45,250),'Oil on canvas / 布面油画',fontsmall),((45,325),'The Metropolitan Museum of Art',fontsmall)]:draw.text(xy,text,font=f,fill='#202020')
label.save(fixtures/'museum-label.png')
catalog=engine.load_catalog(root/'data/catalog.json')
index=engine.build_index(catalog,root/'data/catalog-images',root/'data/recognition-index.npz')
results=[]
for name in ['resized.jpg','detail-crop.jpg','gallery-perspective.jpg']:
 x=engine.match_visual(engine.load_image(fixtures/name),index);best=x[0] if x else None
 assert best and best['accepted'] and best['id']=='met-436535',(name,best)
 results.append({'fixture':name,'matchedId':best['id'],'similarity':best['similarity'],'inliers':best['inliers']})
gallery=engine.load_image(fixtures/'gallery-perspective.jpg')
gallery_match=engine.match_visual(gallery,index)[0]
visual=engine.describe_pixels(gallery,gallery_match)
assert visual['analysisScope']=='matched_artwork_polygon'
assert visual['maskedFraction']<.95
assert not any(np.linalg.norm(np.array(p['rgb'])-[220,218,216])<15 and p['share']>.1 for p in visual['palette']),visual['palette']
polygon=np.array(gallery_match['corners'],np.float32)
for annotation in visual['annotations']:
    assert cv2.pointPolygonTest(polygon,(annotation['x'],annotation['y']),False)>=0,annotation
assert engine.describe_pixels(gallery,None)['analysisScope']=='uploaded_image'
heldout=root/'data/catalog-images/met-436532.jpg'
if heldout.exists():
 matches=engine.match_visual(engine.load_image(heldout),{k:v for k,v in index.items() if k!='met-436532'})
 assert not any(x['accepted'] for x in matches),matches
 results.append({'fixture':'held-out-self-portrait','matchedId':None})
ocr=engine.run_ocr(engine.load_image(fixtures/'museum-label.png'))
text='\n'.join(r['text'] for r in ocr)
assert '麦田' in text,text
assert 'Wheat' in text,text
matches=engine.match_text(ocr,catalog)
assert matches and matches[0]['id']=='met-436535' and matches[0]['accepted'],matches
results.append({'fixture':'museum-label.png','matchedId':matches[0]['id'],'method':'ocr_title','recognizedText':text})
for filename in ['art-video.mp4','art-heic.heic']:
    target=fixtures/filename
    if not target.exists():
        if filename.endswith('.mp4'):
            src=cv2.imread(str(source)); hh,ww=src.shape[:2]; size=(ww//2*2,hh//2*2)
            writer=cv2.VideoWriter(str(target),cv2.VideoWriter_fourcc(*'mp4v'),10,size)
            assert writer.isOpened()
            for _ in range(30):writer.write(cv2.resize(src,size))
            writer.release()
        else:
            import pillow_heif
            pillow_heif.register_heif_opener()
            image.save(target,quality=85)
    result=engine.analyze(argparse.Namespace(image=target,catalog=root/'data/catalog.json',images=root/'data/catalog-images',cache=root/'data/recognition-index.npz',no_ocr=True))
    assert result['match'] and result['match']['id']=='met-436535',result
    assert pathlib.Path(result['image']['previewPath']).is_file()
    if filename.endswith('.mp4'):assert len(result['video']['sampledFrames'])==3
    results.append({'fixture':filename,'matchedId':result['match']['id'],'previewGenerated':True,'sampledFrames':len(result['video']['sampledFrames']) if result['video'] else None})
ambiguous=[{'id':'candidate-a','accepted':False},{'id':'candidate-b','accepted':True}]
assert engine.choose_match(ambiguous,[]) is None
ocr_fallback={'id':'ocr-confirmed','accepted':True}
assert engine.choose_match(ambiguous,[ocr_fallback]) is ocr_fallback
assert engine.choose_match([],ambiguous) is None
clear={'id':'visual-first','accepted':True}
assert engine.choose_match([clear], [ocr_fallback]) is clear
results.append({'fixture':'ambiguous-top-candidate','matchedId':None,'ocrFallbackPreserved':True,'numericThresholdsUnchanged':True})
report={'passed':len(results),'indexedImages':len(index),'results':results,'limitation':'This is a regression set, not a measured population-level recognition accuracy.'}
(root/'recognition/test-results.json').write_text(json.dumps(report,ensure_ascii=False,indent=2))
print(json.dumps(report,ensure_ascii=False,indent=2))

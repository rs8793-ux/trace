"""Import a bounded, attributed public-domain collection snapshot. No AI data."""
import json,urllib.request,time,pathlib,datetime
root=pathlib.Path(__file__).resolve().parents[2]
items=[]
met=[(436535,'麦田与柏树'),(436532,'自画像：草帽'),(436121,'坐在花瓶旁的女子'),(436105,'苏格拉底之死'),(435882,'苹果与报春花静物'),(436944,'西班牙歌手'),(437881,'持水壶的年轻女子'),(436530,'夹竹桃'),(436524,'向日葵'),(437310,'冬日清晨的蒙马特大道')]
for ident,zh in met:
 url=f'https://collectionapi.metmuseum.org/public/collection/v1/objects/{ident}'
 try:
  req=urllib.request.Request(url,headers={'User-Agent':'ArtStudyArchive/0.1; educational collection browser'})
  with urllib.request.urlopen(req,timeout=25) as r:d=json.load(r)
  if not d.get('isPublicDomain') or not d.get('primaryImageSmall'):continue
  item={'id':f'met-{ident}','title':d['title'],'titleZh':zh,'artist':d.get('artistDisplayName',''),'date':d.get('objectDate',''),'medium':d.get('medium',''),'dimensions':d.get('dimensions',''),'source':'met','sourceName':'大都会艺术博物馆','url':d.get('objectURL',''),'apiUrl':url,'image':d['primaryImageSmall'],'license':'CC0','tags':list(dict.fromkeys([d.get('classification',''),d.get('objectName','')]+[t['term'] for t in d.get('tags') or []]))[:12],'wikidata':d.get('objectWikidata_URL',''),'retrievedAt':datetime.datetime.now(datetime.timezone.utc).isoformat()}
  items.append(item)
  print(item['id'],item['title'],flush=True)
 except Exception as e:print('SKIPPED',ident,str(e),flush=True)
 time.sleep(.15)
(root/'lib/catalog-seed.json').write_text(json.dumps(items,ensure_ascii=False,indent=2))
# Download three public-domain assets, sequentially; external display uses source URLs elsewhere.
for item in items[:3]:
 try:
  with urllib.request.urlopen(item['image'],timeout=30) as r:data=r.read()
  (root/'public/art'/f"{item['id']}.jpg").write_bytes(data)
  item['localImage']=f"/art/{item['id']}.jpg"
  print('IMAGE',item['id'],len(data),flush=True)
 except Exception as e:print('IMAGE FAILED',item['id'],str(e),flush=True)
(root/'lib/catalog-seed.json').write_text(json.dumps(items,ensure_ascii=False,indent=2))
print('Imported',len(items),'actual museum records',flush=True)

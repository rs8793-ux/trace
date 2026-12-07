"""Verify downloaded Trace source packs and decoded local images without network access."""
import json,pathlib,collections
from PIL import Image
root=pathlib.Path(__file__).resolve().parents[2]/'data'
load=lambda name:json.loads((root/name).read_text())
catalog=load('catalog.json');refs=load('reference-catalog.json');terms=load('terms.json');registry=load('source-registry.json');va=load('va-cache.json');moma=load('moma-import-report.json')
assert len(catalog)>=22,'The source-verified image sample is incomplete.'
assert len({a['id'] for a in catalog})==len(catalog),'Duplicate catalog identifiers.'
for a in catalog:
 assert a['publicDomain'] and a['license']=='CC0',f"Unverified image rights: {a['id']}"
 with Image.open(root/'catalog-images'/f"{a['id']}.jpg") as im:
  im.verify()
 with Image.open(root/'catalog-images'/f"{a['id']}.jpg") as im:
  assert max(im.size)>=500,f"Insufficient image resolution: {a['id']}"
 assert a['localImage']==f"/api/catalog-image/{a['id']}"
assert len({(t['source'],t['id']) for t in terms})==len(terms)
assert not any(t['id']=='Q35080963' for t in terms),'An article search result was incorrectly imported as a camera concept.'
assert all(a['image']=='' for a in refs if a['source']=='cooperhewitt'),'Cooper Hewitt images are not licensed with the metadata dump.'
assert all(a['cacheExpiresAt']==va['expiresAt'] for a in va['items'])
assert va['expiresAt']>va['fetchedAt'],'V&A cache has no expiry.'
counts=collections.Counter(a['source'] for a in catalog+refs)
for s in registry:
 if s['id'] in counts:assert s['importedCount']==counts[s['id']]
n=sum(1 for _ in (root/'moma-catalog.jsonl').open());artists=sum(1 for _ in (root/'moma-artists.jsonl').open())
assert n==moma['artworks'] and artists==moma['artists'],'MoMA import count mismatch.'
report={'status':'passed','localImageRecords':len(catalog),'permanentReferenceRecords':len(refs),'momaRecords':n,'momaArtists':artists,'terms':len(terms),'registeredSources':len(registry),'vaTtlCachedRecords':len(va['items']),'checks':['CC0 source fields','all image files decoded','minimum long edge >=500px','unique identifiers','restricted images excluded','V&A cache expiry recorded','Wikidata search result topic validated','MoMA full snapshot counts']}
(root/'data-validation-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2))
print(json.dumps(report,ensure_ascii=False))

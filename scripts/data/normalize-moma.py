"""Normalize the official CC0 metadata without fetching restricted MoMA images."""
import csv,json,pathlib,datetime,hashlib,collections,re
root=pathlib.Path(__file__).resolve().parents[2]
source=json.loads((root/'data/moma-source.json').read_text())
artists={}
with (root/'data/raw/moma-Artists.csv').open(newline='',encoding='utf-8-sig') as f:
 for row in csv.DictReader(f):
  ident=row.get('ConstituentID','')
  artists[ident]={'id':ident,'name':row.get('DisplayName',''),'nationality':row.get('Nationality',''),'birthYear':row.get('BeginDate',''),'deathYear':row.get('EndDate',''),'wikidata':row.get('Wiki QID',''),'ulan':row.get('ULAN',''),'source':'moma','url':'https://www.moma.org/artists/'+ident,'license':'CC0-1.0'}
(root/'data/moma-artists.jsonl').write_text(''.join(json.dumps(a,ensure_ascii=False,separators=(',',':'))+'\n' for a in artists.values()))

def domains(row):
 c=row.get('Classification','').lower();d=row.get('Department','').lower();m=row.get('Medium','').lower();t=row.get('Title','').lower()
 out=[]
 if 'painting' in c:out.append('painting')
 if 'sculpture' in c:out.append('sculpture')
 if any(x in c for x in ['print','illustrated book','graphic','drawing','poster']):out.append('graphic_design')
 if 'architecture & design' in d or 'design' in c or 'architecture' in c:
  out.append('graphic_design' if any(x in t+' '+c for x in ['poster','typeface','book','graphic','print','magazine','typography']) else 'product_design')
 if any(x in d+' '+c for x in ['media','performance','film','video','software','digital','installation','sound']):out.append('interaction_design')
 return list(dict.fromkeys(out))

counts=collections.Counter();classes=collections.Counter();n=0;missing_url=0
with (root/'data/raw/moma-Artworks.csv').open(newline='',encoding='utf-8-sig') as f,(root/'data/moma-catalog.jsonl').open('w',encoding='utf-8') as out:
 for row in csv.DictReader(f):
  ident=row.get('ObjectID','')
  if not ident:continue
  ds=domains(row);counts.update(ds);classes[row.get('Classification','')]+=1
  url=row.get('URL','').strip()
  if not url:missing_url+=1
  if not url.startswith('https://'):url=url.replace('http://','https://',1)
  a={'id':'moma-'+ident,'title':row.get('Title',''),'titleZh':'','artist':row.get('Artist',''),'date':row.get('Date',''),'medium':row.get('Medium',''),'dimensions':row.get('Dimensions',''),'source':'moma','sourceName':'纽约现代艺术博物馆 MoMA','url':url or 'https://www.moma.org/collection/','apiUrl':'https://github.com/MuseumofModernArt/collection','image':'','license':'CC0-1.0 (metadata only; images excluded)','imageLicense':'not_included','tags':list(dict.fromkeys([x for x in [row.get('Classification',''),row.get('Department','')] if x])),'wikidata':'','retrievedAt':source['retrievedAt'],'domains':ds,'aliases':[],'cataloged':row.get('Cataloged',''),'constituentIds':row.get('ConstituentID',''),'creditLine':row.get('CreditLine',''),'accessionNumber':row.get('AccessionNumber',''),'sourceDataset':'data/raw/moma-Artworks.csv'}
  out.write(json.dumps(a,ensure_ascii=False,separators=(',',':'))+'\n');n+=1
report={'finishedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'artworks':n,'artists':len(artists),'byDomain':dict(counts),'byClassification':dict(classes),'missingArtworkUrl':missing_url,'imagesDownloaded':0,'license':'CC0-1.0 metadata only; no image rights included','dataSource':source['source']}
(root/'data/moma-import-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2))
print(json.dumps(report,ensure_ascii=False,indent=2))

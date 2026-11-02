import json,re,shutil,hashlib
from pathlib import Path
from PIL import Image
r=Path.cwd(); web=r/'apps/web'; base=web/'public/assets/icons'; src=base/'TutorNearMe_20_Additional_Multicolor_3D_Icons'; dst=base/'coral-bloom/static'
archive=r/'artifacts/design-reviews/TutorNearMe_20_Additional_Multicolor_3D_Icons_originals'; manifest=base/'coral-bloom/icon-locations.json'
groups={'subjects':'subject_history','learner':'learner_absence','tutor':'empty_offerings offering_archived document_upload_error document_deletion_requested document_purging','learning':'homework_graded schedule_conflict','auth':'login_security signup_account otp_verification forgot_password account_locked','achievements':'badge_friendly badge_orderly badge_dedicated rank_elite rank_inspiring rank_tutor_of_the_year'}
ids={id:group for group,words in groups.items() for id in words.split()}
assert len(ids)==20 and src.is_dir() and not archive.exists()
images=sorted(x for x in src.glob('*.png') if x.name!='PREVIEW.png')
found={re.sub(r'^\d\d_\d\d_','',p.stem):p for p in images}
assert len(images)==20 and set(found)==set(ids), (len(images),set(ids)^set(found))
old=json.loads(manifest.read_text(encoding='utf-8'))
assert len(old)==110 and not(set(x['id'] for x in old)&set(ids))
def hash(b):return hashlib.sha256(b).hexdigest()
for x in old:
    p=web/'public'/x['staticSrc'].lstrip('/')
    assert p.is_file() and hash(p.read_bytes())==x['sha256'],x['id']
made=[];record=[]
try:
    for id,p in found.items():
        dest=dst/ids[id]/(id+'.png')
        assert not dest.exists(),dest
        with Image.open(p) as source:
            im=source.convert('RGBA');w,h=im.size
            assert w>=128 and h>=128,(id,w,h)
            k=min(1,464/max(w,h))
            if k<1: im=im.resize((round(w*k),round(h*k)),Image.Resampling.LANCZOS)
            canvas=Image.new('RGBA',(512,512),(0,0,0,0))
            canvas.alpha_composite(im,((512-im.width)//2,(512-im.height)//2))
            dest.parent.mkdir(parents=True,exist_ok=True);canvas.save(dest,optimize=True)
        made.append(dest);b=dest.read_bytes()
        assert Image.open(dest).size==(512,512)
        record.append(dict(id=id,folder=ids[id],filename=dest.name,sha256=hash(b),bytes=len(b),staticSrc='/assets/icons/coral-bloom/static/'+ids[id]+'/'+dest.name,sourceFilename=p.name,sourceSha256=hash(p.read_bytes()),sourceSize=[w,h],generation='additional20',normalization='aspect-preserving to transparent 512x512'))
    archive.parent.mkdir(parents=True,exist_ok=True)
    shutil.move(str(src),str(archive))
    manifest.write_text(json.dumps(old+record,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
except Exception:
    if archive.exists() and not src.exists():shutil.move(str(archive),str(src))
    for p in made:p.unlink(missing_ok=True)
    raise
print(json.dumps({'installed':len(record),'total':len(old+record),'folderCounts':{g:sum(x['folder']==g for x in old+record) for g in set(x['folder'] for x in old+record)},'archivedSource':str(archive)},ensure_ascii=False))
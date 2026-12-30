use serde::Serialize;
use std::{fs, path::{Path,PathBuf,Component}, collections::HashSet, io::Read};
type Result<T> = std::result::Result<T,String>;
const MAX_BLK:u64=1024*1024;
#[derive(Clone,Serialize)]
pub struct Choice { pub id:String,pub name:String,pub aircraft:String, #[serde(skip_serializing_if="Option::is_none")] pub origin:Option<&'static str> }
#[derive(Serialize,Default)]
pub struct Options { pub cockpits:Vec<Choice>, pub exteriors:Vec<Choice> }
#[derive(Serialize)]
pub struct Merged { pub name:String,pub aircraft:String }
struct Rule { lo:usize,hi:usize,from:String,to:String,simple:bool }
struct Skin { choice:Choice,dir:PathBuf,blk:PathBuf,text:String,rules:Vec<Rule>,cockpit:bool,exterior:bool }

fn err(e:impl std::fmt::Display)->String {e.to_string()}
fn safe(path:&Path,dir:bool)->bool {
    fs::symlink_metadata(path).is_ok_and(|m|{
        #[cfg(windows)] {use std::os::windows::fs::MetadataExt; if m.file_attributes()&0x400!=0 {return false;}}
        !m.file_type().is_symlink() && if dir {m.is_dir()} else {m.is_file()}
    })
}
fn leaf(s:&str)->bool {
    !s.is_empty() && s.len()<=768 && !s.starts_with('.') && !s.ends_with(['.',' ']) &&
    !s.chars().any(|c|c.is_control()||matches!(c,'/'|'\\'|':'|'<'|'>'|'?'|'*'|'"'|'|')) &&
    matches!(Path::new(s).components().next(),Some(Component::Normal(_)))
}
fn root(path:&Path)->Result<PathBuf>{
    if !safe(path,true) {return Err("Live UserSkins was not found or is a linked folder.".into());}
    let path=path.canonicalize().map_err(err)?;
    if !path.file_name().is_some_and(|s|s.eq_ignore_ascii_case("UserSkins")) {return Err("Invalid Live UserSkins folder.".into());}
    Ok(path)
}
#[derive(Clone,Copy)]
struct Tok<'a>{s:&'a str,lo:usize,hi:usize,quoted:bool}
fn tokens(text:&str)->Result<Vec<Tok<'_>>>{
    let b=text.as_bytes();let mut i=0;let mut v=vec![];
    while i<b.len(){
        if b[i].is_ascii_whitespace(){i+=1;continue;}
        if b[i..].starts_with(b"//"){while i<b.len()&&b[i]!=b'\n'{i+=1;}continue;}
        if b[i..].starts_with(b"/*"){let Some(end)=b[i+2..].windows(2).position(|s|s==b"*/") else{return Err("Unclosed BLK comment.".into());};i+=end+4;continue;}
        let lo=i;
        let quoted=b[i]==b'"';
        if quoted {
            i+=1;
            while i<b.len() && b[i]!=b'"'{if b[i]==b'\\'{i+=1;}i+=1;}
            if i>=b.len(){return Err("Unclosed BLK string.".into());}
            i+=1;
        } else if b"{}:;=,".contains(&b[i]){i+=1;}
        else {
            i+=1;while i<b.len()&&!b[i].is_ascii_whitespace()&&!b"{}:;=,".contains(&b[i])&&b[i]!=b'"'&&!b[i..].starts_with(b"//")&&!b[i..].starts_with(b"/*"){i+=1;}
        }
        let s=if quoted{&text[lo+1..i-1]}else{&text[lo..i]};
        v.push(Tok{s,lo,hi:i,quoted});
    }
    Ok(v)
}
fn parse_rules(text:&str)->Result<Vec<Rule>>{
    let t=tokens(text)?; let mut rules=vec![]; let mut i=0;let mut depth=0u32;
    while i<t.len(){
        let x=t[i];
        if !x.quoted && x.s.eq_ignore_ascii_case("include"){return Err("External BLK includes cannot be merged safely.".into());}
        if depth==0 && !x.quoted && x.s.eq_ignore_ascii_case("replace_tex"){
            if t.get(i+1).is_none_or(|x|x.quoted||x.s!="{"){return Err("Unsupported texture rule.".into());}
            let mut j=i+2; let mut from=None; let mut to=None; let mut simple=true;
            while let Some(a)=t.get(j){
                if !a.quoted&&a.s=="}"{break;}
                if !a.quoted && a.s==";"{j+=1;continue;}
                let Some(f)=t.get(j..j+5) else{return Err("Invalid texture rule.".into());};
                if f[0].quoted||f[1].s!=":"||f[3].s!="="{return Err("Unsupported texture mapping.".into());}
                match f[0].s.to_ascii_lowercase().as_str(){
                    "from" if from.is_none() && f[2].s=="t" && f[4].quoted=>from=Some(f[4].s),
                    "to" if to.is_none() && f[2].s=="t" && f[4].quoted=>to=Some(f[4].s),
                    "from"|"to"=>return Err("Invalid or duplicate texture mapping.".into()),
                    _=>{simple=false;}
                }
                j+=5;
            }
            let Some(end)=t.get(j) else{return Err("Unclosed texture mapping.".into());};
            rules.push(Rule{lo:x.lo,hi:end.hi,from:from.ok_or("Missing source texture.")?.into(),to:to.ok_or("Missing destination texture.")?.into(),simple});
            i=j+1;continue;
        }
        if !x.quoted{
            if x.s=="{"{depth+=1;}
            if x.s=="}"{depth=depth.checked_sub(1).ok_or("Unbalanced BLK.")?;}
        }
        i+=1;
    }
    if depth!=0{return Err("Unbalanced BLK.".into());}
    Ok(rules)
}
fn cockpit(rule:&Rule)->bool {
    let source=rule.from.to_ascii_lowercase();
    source.contains("_cockpit_")||source.contains("_interior_")||source.contains("_cockpit*")
}
fn find_blks(dir:&Path,depth:u8,limit:&mut u32)->Result<Vec<PathBuf>>{
    *limit=limit.checked_sub(1).ok_or("Skin has too many nested folders.")?;
    let entries=fs::read_dir(dir).map_err(err)?.collect::<std::io::Result<Vec<_>>>().map_err(err)?;
    let blks:Vec<_>=entries.iter().map(|e|e.path()).filter(|p|p.extension().is_some_and(|s|s.eq_ignore_ascii_case("blk"))).collect();
    if !blks.is_empty(){
        if blks.iter().any(|b|!safe(b,false)){return Err("Skin has a linked aircraft definition.".into());}
        return Ok(blks);
    }
    if depth==0{return Ok(vec![]);}
    let mut found=vec![];
    for e in entries {
        let p=e.path();
        if safe(&p,true) {
            let nested=find_blks(&p,depth-1,limit)?;
            if !nested.is_empty()&&!found.is_empty(){return Err("Skin folder contains several nested skin roots.".into());}
            found.extend(nested);
        }
    }
    Ok(found)
}
fn candidates(root:&Path,id:&str)->Result<Vec<PathBuf>>{
    if !leaf(id){return Err("Invalid skin folder.".into());}
    let dir=root.join(id);
    if !safe(&dir,true)||dir.canonicalize().map_err(err)?.parent()!=Some(root){return Err("Skin folder is unavailable or linked.".into());}
    find_blks(&dir,3,&mut 256)
}
fn inspect(root:&Path,id:&str,exterior:bool)->Result<Skin>{
    let (folder,aircraft)=id.split_once('|').map_or((id,None),|(f,a)|(f,Some(a)));
    if aircraft.is_some_and(|s|!crate::cockpit::valid_slug(s)){return Err("Invalid aircraft choice.".into());}
    let all=candidates(root,folder)?;
    if exterior&&all.len()!=1{return Err("Choose an exterior with one aircraft definition.".into());}
    let mut matches=all.into_iter().filter(|b|aircraft.is_none_or(|a|b.file_stem().and_then(|s|s.to_str())==Some(a)));
    let blk=matches.next().ok_or("No matching aircraft skin definition.")?;
    if matches.next().is_some(){return Err("Choose a specific cockpit aircraft.".into());}
    read_skin(folder,id,blk)
}
fn image_header(path:&Path)->bool{
    let Ok(mut f)=fs::File::open(path) else{return false};
    let Ok(md)=f.metadata() else{return false};
    let len=md.len();
    let mut b=[0u8;128];
    if path.extension().is_some_and(|x|x.eq_ignore_ascii_case("dds")){
        if f.read_exact(&mut b).is_err(){return false;}
        let u=|i:usize|u32::from_le_bytes(b[i..i+4].try_into().unwrap());
        let (w,h)=(u(16) as u64,u(12) as u64);
        if &b[..4]!=b"DDS "||u(4)!=124||u(76)!=32||w==0||h==0||w>16384||h>16384{return false;}
        let (start,minimum)=if u(80)&4!=0{
            match &b[84..88]{
                b"DX10"=>{let mut dx=[0;20];if f.read_exact(&mut dx).is_err(){return false;}
                    let fmt=u32::from_le_bytes(dx[..4].try_into().unwrap());
                    let pixels=w*h;
                    let blocks=w.div_ceil(4)*h.div_ceil(4);
                    let size=match fmt {70..=72|79..=81=>blocks*8,73..=78|82..=84|94..=99=>blocks*16,27..=32|87..=93=>pixels*4,_=>1};
                    (148,size)},
                b"DXT1"|b"ATI1"|b"BC4U"|b"BC4S"=>(128,w.div_ceil(4)*h.div_ceil(4)*8),
                b"DXT2"|b"DXT3"|b"DXT4"|b"DXT5"|b"ATI2"|b"BC5U"|b"BC5S"=>(128,w.div_ceil(4)*h.div_ceil(4)*16),
                _=>(128,1)
            }
        }else{
            let bits=u(88) as u64;
            if bits==0||bits>128{return false;}
            (128,(w*bits).div_ceil(8)*h)
        };
        return len>=start+minimum;
    }
    if !path.extension().is_some_and(|x|x.eq_ignore_ascii_case("tga"))||f.read_exact(&mut b[..18]).is_err(){return false;}
    let v=|i:usize|u16::from_le_bytes(b[i..i+2].try_into().unwrap()) as u64;
    let (w,h)=(v(12),v(14));
    let bytes=(b[16] as u64).div_ceil(8);
    if w==0||h==0||w>16384||h>16384||!(1..=4).contains(&bytes)||!matches!(b[2],1|2|3|9|10|11){return false;}
    let palette=if matches!(b[2],1|9){
        if b[1]!=1||v(5)==0||b[7]==0{return false;}
        v(5)*(b[7] as u64).div_ceil(8)
    }else{if b[1]!=0{return false;}0};
    let data=if b[2]<9{w*h*bytes}else{(w*h).div_ceil(128)*(bytes+1)};
    len>=18+b[0] as u64+palette+data
}
fn cockpit_texture(dir:&Path,r:&Rule)->bool{
    leaf(&r.to)&&safe(&dir.join(&r.to),false)&&image_header(&dir.join(&r.to))
}
fn legacy_photo(folder:&str,aircraft:&str,rules:&[Rule],valid:bool)->bool{
    if !valid||rules.len()!=1{return false;}
    let prefix=&aircraft[..aircraft.len().min(64)];
    let base=format!("{prefix}-cockpit-photo");
    let matches=folder==base||folder.strip_prefix(&format!("{base}-")).is_some_and(|s|
        s.parse::<u8>().is_ok_and(|n|(2..=99).contains(&n)&&s==n.to_string()));
    matches&&rules[0].from.strip_suffix('*').is_some_and(|asset|rules[0].to==format!("{asset}.dds"))
}
fn origin(dir:&Path,id:&str,folder:&str,aircraft:&str,rules:&[Rule],valid:bool)->Option<&'static str>{
    if !valid||rules.len()!=1{return None;}
    if !id.contains('|'){
        let path=dir.join(".wt-studio-cockpit");
        if safe(&path,false){
            let mut s=String::new();
            if fs::File::open(path).ok()?.take(1025).read_to_string(&mut s).is_ok()&&s.len()<=1024{
                let fields:Vec<_>=s.lines().collect();
                if fields.len()==6&&fields[0]=="wt-studio-cockpit-v1"&&fields[2]==aircraft&&fields[3]==rules[0].to{
                    if fields[1]=="photo"{return Some("studio");}
                    if fields[1]=="template"{
                        let m=fs::metadata(dir.join(fields[3])).ok()?;
                        let stamp=crate::cockpit::skin_texture_stamp(&m);
                        return Some(if fields[4]==m.len().to_string()&&fields[5]==stamp.to_string(){"template"}else{"studio"});
                    }
                }
            }
        }
        if legacy_photo(folder,aircraft,rules,valid){return Some("studio");}
    }
    None
}
fn read_skin(folder:&str,id:&str,blk:PathBuf)->Result<Skin>{
    let dir=blk.parent().ok_or("No skin folder.")?.to_owned();
    let aircraft=blk.file_stem().and_then(|s|s.to_str()).filter(|s|crate::cockpit::valid_slug(s))
        .ok_or("Invalid aircraft ID.")?.to_owned();
    let mut text=String::new();
    fs::File::open(&blk).map_err(err)?.take(MAX_BLK+1).read_to_string(&mut text).map_err(err)?;
    if text.len() as u64>MAX_BLK{return Err("Skin definition is too large.".into());}
    let offset=if text.starts_with('\u{feff}'){3}else{0};
    let mut rules=parse_rules(&text[offset..])?;
    for r in &mut rules{r.lo+=offset;r.hi+=offset;}
    let mut cockpit_rules=rules.iter().filter(|r|cockpit(r)).peekable();
    let any_cockpit=cockpit_rules.peek().is_some()&&cockpit_rules.all(|r|r.simple&&pattern(&r.from).is_ok()&&cockpit_texture(&dir,r));
    let origin=origin(&dir,id,folder,&aircraft,&rules,any_cockpit);
    let exterior=rules.iter().any(|r|!cockpit(r));
    Ok(Skin{choice:Choice{id:id.into(),name:folder.into(),aircraft,origin},dir,blk,text,rules,cockpit:any_cockpit,exterior})
}
pub fn options(path:&Path)->Result<Options>{
    let root=root(path)?;
    let mut result=Options::default();
    for entry in fs::read_dir(&root).map_err(err)?.flatten() {
        let n=entry.file_name(); let Some(n)=n.to_str() else{continue};
        if let Ok(blks)=candidates(&root,n){
            let single=blks.len()==1;
            for blk in blks {
                let Some(aircraft)=blk.file_stem().and_then(|s|s.to_str()) else{continue};
                let id=if single{n.to_owned()}else{format!("{n}|{aircraft}")};
                if let Ok(s)=read_skin(n,&id,blk){
                    if s.cockpit{result.cockpits.push(s.choice.clone());}
                    if single&&s.exterior{result.exteriors.push(s.choice);}
                }
            }
        }
    }
    result.cockpits.sort_by_key(|s|s.name.to_lowercase());
    result.exteriors.sort_by_key(|s|s.name.to_lowercase());
    Ok(result)
}
fn copy_tree(source:&Path,out:&Path,depth:u32,skip:&Path,remaining:&mut u32)->Result<()> {
    if depth>16 || !safe(source,true) {return Err("Complex or linked exterior folders cannot be copied safely.".into());}
    for e in fs::read_dir(source).map_err(err)? {
        let e=e.map_err(err)?;let from=e.path();if from==skip || (depth==0 && e.file_name()==".wt-studio-cockpit"){continue;} let to=out.join(e.file_name());
        *remaining=remaining.checked_sub(1).ok_or("Exterior skin contains too many files.")?;
        if safe(&from,true){fs::create_dir(&to).map_err(err)?;copy_tree(&from,&to,depth+1,skip,remaining)?;}
        else if safe(&from,false){fs::copy(&from,&to).map_err(err)?;}
        else{return Err("Exterior skin contains a linked file or folder.".into());}
    }
    Ok(())
}
fn pattern(s:&str)->Result<(String,bool)>{
   let s=s.to_ascii_lowercase();
   let w=s.ends_with('*');
   let base=if w{&s[..s.len()-1]}else{&s};
   if base.is_empty()||base.contains(['*','?','\\','/']) {return Err("Cannot safely combine this texture pattern.".into());}
   let concrete=["_c","_a","_n","_d","_p","_m","_s","_c_dmg","_n_dmg","_a_dmg","_d_dmg"]
       .iter().any(|suffix|base.ends_with(suffix));
   Ok((base.into(),w&&!concrete))
}
fn overlaps(a:&(String,bool), b:&(String,bool))->bool{
   a.0==b.0 || (a.1&&b.0.starts_with(&a.0)) || (b.1&&a.0.starts_with(&b.0))
}
pub fn merge(path:&Path,cockpit_id:&str,exterior_id:&str)->Result<Merged>{
    let root=root(path)?;
    let c=inspect(&root,cockpit_id,false)?;let e=inspect(&root,exterior_id,true)?;
    if c.dir==e.dir||c.dir.canonicalize().map_err(err)?==e.dir.canonicalize().map_err(err)?{
        return Err("Choose two different skins.".into());
    }
    if c.choice.aircraft!=e.choice.aircraft {return Err("Both skins must belong to the same aircraft.".into());}
    if !c.cockpit||!e.exterior{return Err("Choose a cockpit skin and an exterior skin.".into());}
    let mut plan=vec![];let mut remove=HashSet::new();
    for r in c.rules.iter().filter(|r|cockpit(r)){
        if !r.simple{return Err("Cockpit mapping has unsupported modifiers.".into());}
        let incoming=pattern(&r.from)?;
        if !leaf(&r.to) || !safe(&c.dir.join(&r.to),false) ||
            !Path::new(&r.to).extension().is_some_and(|x|x.eq_ignore_ascii_case("dds")||x.eq_ignore_ascii_case("tga")){
            return Err("The cockpit texture must be a regular DDS or TGA in the skin folder.".into());
        }
        if plan.iter().any(|(_,p):&(&Rule,(String,bool))|overlaps(&incoming,p)){return Err("Cockpit skin contains conflicting texture mappings.".into());}
        for (i,x) in e.rules.iter().enumerate(){
            let existing=pattern(&x.from)?;
            if overlaps(&incoming,&existing){
                if incoming!=existing||!x.simple||!cockpit(x)||!remove.insert(i){return Err("The exterior contains an overlapping texture rule.".into());}
            }
        }
        plan.push((r,incoming));
    }
    if stored(&e)?.is_some(){return Err("This exterior already has an editable cockpit. Use Edit cockpit on that skin or select an exterior without a project.".into());}
    let source_project=stored(&c)?;
    let source_json=if source_project.is_some(){Some(read_project(&root,cockpit_id.split('|').next().unwrap_or(cockpit_id),&c.choice.aircraft)?)}else{None};
    let mut transferred=vec![];
    let stage=tempfile::Builder::new().prefix(".wt-merge-").tempdir_in(&root).map_err(err)?;
    copy_tree(&e.dir,stage.path(),0,&e.blk,&mut 4096)?;
    let mut text=String::new();let mut cursor=0;
    for (i,r) in e.rules.iter().enumerate(){
        if remove.contains(&i){text.push_str(&e.text[cursor..r.lo]);cursor=r.hi;}
    }
    text.push_str(&e.text[cursor..]);
    for (i,(rule,pattern)) in plan.iter().enumerate(){
        let binding=source_project.as_ref().and_then(|p|p.records.iter().find(|r|r.asset==pattern.0&&r.generated==rule.to));
        let ext=Path::new(&rule.to).extension().and_then(|s|s.to_str()).ok_or("Invalid image extension.")?;
        let mut dest=None;
        for n in 1..=999{
            let kind=if binding.is_some(){"project_"}else{""};
            let name=format!("studio_cockpit_{kind}{}_{n}.{}",i+1,ext.to_ascii_lowercase());
            let file=stage.path().join(&name);
            match fs::OpenOptions::new().create_new(true).write(true).open(&file){
                Ok(mut out)=>{std::io::copy(&mut fs::File::open(c.dir.join(&rule.to)).map_err(err)?,&mut out).map_err(err)?;
                    out.sync_all().map_err(err)?;dest=Some(name);break;}
                Err(e) if e.kind()==std::io::ErrorKind::AlreadyExists=>continue,
                Err(e)=>return Err(err(e)),
            }
        }
        let dest=dest.ok_or("No free cockpit texture filename.")?;
        if let Some(b)=binding{
            let original=b.original.as_ref().map(|(from,to)|copy_project_base(&c.dir.join(to),stage.path(),i+1).map(|name|(from.clone(),name))).transpose()?;
            transferred.push(Binding{asset:b.asset.clone(),generated:dest.clone(),original});
        }
        // Incoming pattern is emitted from the original BLK string; reject escapes/quotes.
        if rule.from.chars().any(|c|c.is_control()||matches!(c,'"'|'\\')){return Err("Invalid cockpit texture pattern.".into());}
        text.push_str(&format!("\n\nreplace_tex{{\n  from:t=\"{}\"\n  to:t=\"{dest}\"\n}}\n",rule.from));
    }
    if let Some(project)=source_json{
        if source_project.as_ref().is_none_or(|p|p.records.len()!=transferred.len()){
            return Err("Not all editable cockpit bindings could be migrated.".into());
        }
        fs::write(stage.path().join(PROJECT),project).map_err(err)?;
        fs::write(stage.path().join(BASES),serde_json::to_vec(&ProjectBase{slug:c.choice.aircraft.clone(),records:transferred}).map_err(err)?).map_err(err)?;
    }
    let blk_name=e.blk.file_name().ok_or("Missing exterior BLK.")?;
    let out=stage.path().join(blk_name);
    let mut f=fs::OpenOptions::new().write(true).create_new(true).open(out).map_err(err)?;
    use std::io::Write;
    f.write_all(text.as_bytes()).and_then(|_|f.sync_all()).map_err(err)?;
    drop(f);
    let main:String=e.choice.name.chars().scan(0,|n,c|{*n+=c.len_utf16();(*n<=185).then_some(c)}).collect();
    for n in 1..=999 {
        let name=if n==1{format!("Cockpit + {main}")}else{format!("Cockpit + {main} ({n})")};
        let dest=root.join(&name);
        if fs::symlink_metadata(&dest).is_ok(){continue;}
        match fs::rename(stage.path(),&dest){
            Ok(())=>return Ok(Merged{name,aircraft:e.choice.aircraft}),
            Err(_) if fs::symlink_metadata(&dest).is_ok()=>continue,
            Err(e)=>return Err(err(e)),
        }
    }
    Err("No free merged skin folder name.".into())
}

#[derive(Serialize)]
pub struct EditInfo { aircraft:String, overrides:bool, name:String, variants:Vec<String> }
pub fn edit_info(path:&Path,folder:&str,slug:Option<&str>)->Result<EditInfo>{
    let root=root(path)?;
    let (source,folder)=edit_source(&root,folder)?;
    let mut variants:Vec<_>=candidates(&source,folder)?.iter()
        .filter_map(|p|p.file_stem().and_then(|s|s.to_str()))
        .filter(|s|crate::cockpit::valid_slug(s)).map(str::to_owned).collect();
    variants.sort_unstable();variants.dedup();
    let selected=slug.or_else(||variants.first().map(String::as_str));
    let s=editable(&source,folder,selected)?;
    Ok(EditInfo{aircraft:s.choice.aircraft,overrides:s.rules.iter().any(cockpit)||safe(&s.dir.join(PROJECT),false),name:s.choice.name,variants})
}
fn edit_source<'a>(root:&Path,folder:&'a str)->Result<(PathBuf,&'a str)>{
    let Some((stage,folder))=folder.split_once('/') else{return Ok((root.to_owned(),folder));};
    let suffix=stage.strip_prefix(".wtstudio-cockpit-").ok_or("Invalid cockpit download.")?;
    if suffix.len()!=8||!suffix.bytes().all(|b|b.is_ascii_lowercase()||b.is_ascii_digit()||b==b'_')||!leaf(folder){
        return Err("Invalid cockpit download.".into());
    }
    let parent=root.parent().ok_or("Missing Live game folder.")?;
    let dir=parent.join(stage);
    if !safe(&dir,true){return Err("The temporary cockpit download is unavailable.".into());}
    let dir=dir.canonicalize().map_err(err)?;
    if dir.parent()!=Some(parent){return Err("The temporary cockpit download is linked.".into());}
    Ok((dir,folder))
}
fn editable(root:&Path,folder:&str,slug:Option<&str>)->Result<Skin>{
    if !leaf(folder){return Err("Use a local skin folder name.".into());}
    let id=match slug{Some(a) if crate::cockpit::valid_slug(a)=>format!("{folder}|{a}"),
        Some(_)=>return Err("Invalid aircraft ID.".into()),None=>folder.into()};
    let s=inspect(root,&id,false)?;
    if s.rules.is_empty() && !safe(&s.dir.join(PROJECT),false) {return Err("This skin has no usable texture rules.".into());}
    Ok(s)
}
fn override_rule<'a>(s:&'a Skin,asset:&str)->Result<Option<&'a Rule>>{
    if !crate::cockpit::valid_slug(asset){return Err("Invalid cockpit asset.".into());}
    let mut matched=None;
    for r in &s.rules {
        let p=pattern(&r.from)?;
        if p.0==asset{
            if !r.simple||matched.is_some(){return Err("Ambiguous cockpit texture override.".into());}
            matched=Some(r);
        }else if overlaps(&p,&(asset.into(),true)){
            return Err("A broad wildcard still covers this cockpit texture. Narrow the wildcard before editing the skin.".into());
        }
    }
    Ok(matched)
}
type Pixels=(u32,u32,Vec<u8>);
fn decode_local(dir:&Path,r:&Rule)->Result<Pixels>{
    let file=dir.join(&r.to);
    if !cockpit_texture(dir,r){return Err("The existing cockpit override is missing, linked, or not a valid DDS/TGA.".into());}
    let mut b=Vec::new();
    fs::File::open(&file).map_err(err)?.take(384*1024*1024+1).read_to_end(&mut b).map_err(err)?;
    if b.len()>384*1024*1024{return Err("Cockpit texture is too large.".into());}
    if file.extension().is_some_and(|s|s.eq_ignore_ascii_case("dds")){decode_dds(&b)}else{decode_tga(&b)}
}
// Read-only exterior previews share the editor's path, BLK and image checks.
pub(crate) struct ExteriorPaint {
    pub files: Vec<(String,PathBuf)>,
    pub missing: Vec<String>,
    pub definition: PathBuf,
}
pub(crate) fn exterior_files(path:&Path,folder:&str,slug:&str)->Result<ExteriorPaint>{
    let base=root(path)?;
    let (source,name)=edit_source(&base,folder)?;
    let skin=editable(&source,name,Some(slug))?;
    let mut files=Vec::new();
    let mut missing=Vec::new();
    for rule in &skin.rules {
        if !rule.simple || !leaf(&rule.to) { continue; }
        let key=rule.from.trim_end_matches('*').to_ascii_lowercase();
        if key.is_empty() || key.contains(['*','?','/','\\']) { continue; }
        let file=skin.dir.join(&rule.to);
        if !file.extension().is_some_and(|x|x.eq_ignore_ascii_case("dds")||x.eq_ignore_ascii_case("tga")){continue;}
        if safe(&file,false) {
            files.push((key,file));
        }else{
            missing.push(key);
        }
    }
    Ok(ExteriorPaint{files,missing,definition:skin.blk})
}

pub(crate) fn exterior_pixels(file:&Path)->Result<Pixels>{
    if !safe(file,false)||!image_header(file){return Err("Invalid skin image.".into());}
    let mut input=fs::File::open(file).map_err(err)?;
    if input.metadata().map_err(err)?.len()>384*1024*1024{return Err("Skin texture exceeds 384 MB.".into());}
    if file.extension().is_some_and(|s|s.eq_ignore_ascii_case("dds")){
        // Read a native mip level directly, avoiding full 4K/8K decompression.
        use std::io::{Seek,SeekFrom};
        let mut h=vec![0u8;128];
        input.read_exact(&mut h).map_err(err)?;
        let word=|at:usize| u32::from_le_bytes(h[at..at+4].try_into().unwrap());
        let (mut w,mut height,mips,flags)=(word(16),word(12),word(28),word(80));
        let block=match &h[84..88]{
            b"DXT1"=>8,b"DXT3"|b"DXT5"=>16,
            b"DX10"=>{
                let mut dx=[0;20];input.read_exact(&mut dx).map_err(err)?;
                h.extend_from_slice(&dx);
                match u32::from_le_bytes(dx[..4].try_into().unwrap()){
                    70..=72=>8,73..=78|97..=99=>16,_=>0
                }
            },
            _=>0
        };
        if block>0 && flags&4!=0 && (2..=16).contains(&mips){
            let mut offset=h.len() as u64;
            let size=|w:u32,y:u32|u64::from(w.div_ceil(4))*u64::from(y.div_ceil(4))*block;
            for _ in 1..mips{
                if w.max(height)<=2048 {break}
                offset+=size(w,height); w=(w/2).max(1);height=(height/2).max(1);
            }
            if offset+size(w,height)<=input.metadata().map_err(err)?.len(){
                input.seek(SeekFrom::Start(offset)).map_err(err)?;
                h[12..16].copy_from_slice(&height.to_le_bytes());h[16..20].copy_from_slice(&w.to_le_bytes());
                input.take(size(w,height)).read_to_end(&mut h).map_err(err)?;
                return decode_dds(&h);
            }
        }
        input.take(384*1024*1024).read_to_end(&mut h).map_err(err)?;
        decode_dds(&h)
    }else{
        let mut bytes=Vec::new();input.take(384*1024*1024).read_to_end(&mut bytes).map_err(err)?;
        decode_tga(&bytes)
    }
}
fn decode_dds(b:&[u8])->Result<Pixels>{
    if b.len()<128||&b[..4]!=b"DDS "{return Err("Invalid DDS header.".into());}
    let u=|i:usize|u32::from_le_bytes(b[i..i+4].try_into().unwrap());
    let (w,h)=(u(16),u(12));
    checked_dimensions(w,h)?;
    if u(112)&0x20fe00!=0{return Err("Only flat cockpit DDS textures can be edited.".into());}
    use bcn_decode::Format;
    let (fmt,skip,dx)=if u(80)&4!=0{
        match &b[84..88]{
            b"DXT1"=>(Some(Format::Bc1),128,0),b"DXT3"=>(Some(Format::Bc2),128,0),b"DXT5"=>(Some(Format::Bc3),128,0),
            b"DX10"=>{
                if b.len()<148||u(132)!=3||u(136)&4!=0||u(140)!=1{return Err("Unsupported DDS texture layout.".into());}
                let dx=u(128);
                let f=match dx{70..=72=>Some(Format::Bc1),73..=75=>Some(Format::Bc2),76..=78=>Some(Format::Bc3),97..=99=>Some(Format::Bc7),
                    27..=29|87|88|90..=93=>None,_=>return Err("Unsupported DX10 cockpit format.".into())};
                (f,148,dx)
            },
            _=>return Err("Unsupported compressed cockpit DDS.".into())
        }
    }else{(None,128,0)};
    if let Some(fmt)=fmt{
        let rgba=bcn_decode::decode_rgba8_to_vec(fmt,&b[skip..],w as usize,h as usize).map_err(|e|format!("Cannot decode cockpit DDS: {e:?}"))?;
        return Ok((w,h,rgba));
    }
    let (bytes,masks)=match dx{
       27..=29=>(4,[0xff,0xff00,0xff0000,0xff000000]),
       87|90|91=>(4,[0xff0000,0xff00,0xff,0xff000000]),
       88|92|93=>(4,[0xff0000,0xff00,0xff,0]),
       0 if matches!(u(88),24|32)=>(u(88) as usize/8,[u(92),u(96),u(100),u(104)]),
       _=>return Err("Unsupported uncompressed cockpit DDS.".into()),
    };
    if masks[..3].contains(&0){return Err("Invalid DDS colour masks.".into());}
    let stride=w as usize*bytes;
    let mut pitch=if u(8)&8!=0{(u(20) as usize).max(stride)}else{stride};
    if pitch>stride+4096||b.len().saturating_sub(skip)<pitch*h as usize{pitch=stride;}
    if b.len().saturating_sub(skip)<pitch*h as usize{return Err("Truncated cockpit DDS.".into());}
    let channel=|v:u32,m:u32|{
        if m==0{return 255;}
        let s=m.trailing_zeros();
        let top=u64::from(m>>s);
        ((u64::from((v&m)>>s)*255+top/2)/top) as u8
    };
    let mut rgba=Vec::with_capacity(w as usize*h as usize*4);
    for row in b[skip..skip+pitch*h as usize].chunks_exact(pitch){
        for pixel in row[..stride].chunks_exact(bytes){
            let mut raw=[0;4];raw[..bytes].copy_from_slice(pixel);let v=u32::from_le_bytes(raw);
            rgba.extend(masks.map(|m|channel(v,m)));
        }
    }
    Ok((w,h,rgba))
}
fn checked_dimensions(w:u32,h:u32)->Result<()> {
    if w==0||h==0||w>8192||h>8192{return Err("Cockpit texture dimensions are out of range.".into());}
    Ok(())
}
fn decode_tga(b:&[u8])->Result<Pixels>{
    if b.len()<18{return Err("Invalid TGA header.".into());}
    let u=|i:usize|u16::from_le_bytes([b[i],b[i+1]]) as u32;
    let (w,h)=(u(12),u(14));checked_dimensions(w,h)?;
    let bytes=match (b[2],b[16]){(2|10,24)=>3,(2|10,32)=>4,(3|11,8)=>1,_=>return Err("Unsupported cockpit TGA layout.".into())};
    if b[1]!=0||b[17]&0xc0!=0{return Err("Unsupported cockpit TGA layout.".into());}
    let mut pos=18+b[0] as usize;
    let total=w as usize*h as usize;
    let mut rgba=vec![0;total*4];
    let mut out=0;
    while out<total{
        let header=if b[2]>=9{let v=*b.get(pos).ok_or("Truncated TGA packet.")?;pos+=1;v}else{0};
        let count=(header&127) as usize+1;
        if out+count>total{return Err("Invalid TGA packet size.".into());}
        for n in 0..count{
            let px=b.get(pos..pos+bytes).ok_or("Truncated cockpit TGA.")?;
            let col=match bytes{1=>[px[0],px[0],px[0],255],3=>[px[2],px[1],px[0],255],_=>[px[2],px[1],px[0],px[3]]};
            let (mut x,mut y)=(out%w as usize,out/w as usize);
            if b[17]&16!=0{x=w as usize-1-x;}if b[17]&32==0{y=h as usize-1-y;}
            let i=(y*w as usize+x)*4;rgba[i..i+4].copy_from_slice(&col);
            if header&128==0||n+1==count{pos+=bytes;}
            out+=1;
        }
    }
    Ok((w,h,rgba))
}
pub fn edit_png(path:&Path,folder:&str,slug:&str,asset:&str)->Result<Vec<u8>>{
    let base=root(path)?;
    let (source,folder)=edit_source(&base,folder)?;
    let skin=editable(&source,folder,Some(slug))?;
    let project=stored(&skin)?; let Some(rule)=base_rule(&skin,asset,project.as_ref())? else{return Ok(vec![]);};
    if !crate::cockpit::resolved_names(base.parent().ok_or("Missing Live game folder.")?,slug).iter().any(|a|a==asset){return Err("Not a verified cockpit texture for this aircraft.".into());}
    let (w,h,rgba)=decode_local(&skin.dir,&rule)?;
    let mut out=vec![];
    let mut png=png::Encoder::new(&mut out,w,h);
    png.set_color(png::ColorType::Rgba);png.set_depth(png::BitDepth::Eight);
    let mut writer=png.write_header().map_err(err)?;
    writer.write_image_data(&rgba).map_err(err)?;
    writer.finish().map_err(err)?;
    Ok(out)
}
pub fn save_edit(game:&Path,path:&Path,folder:&str,slug:&str,m:crate::cockpit::Mask)->Result<crate::cockpit::Template>{
    let root=root(path)?;
    if game.canonicalize().map_err(err)?.join("UserSkins")!=root{return Err("Invalid Live UserSkins root.".into());}
    let (source,folder)=edit_source(&root,folder)?;
    let skin=editable(&source,folder,Some(slug))?;
    let rule=override_rule(&skin,&m.asset)?;
    let (w,h,rgba)=if let Some(r)=rule{
        if !crate::cockpit::resolved_names(game,slug).iter().any(|a|a==&m.asset){return Err("Not a verified cockpit texture for this aircraft.".into());}
        decode_local(&skin.dir,r)?}else{crate::cockpit::stock_image(game,slug,&m.asset)?};
    let pixels=crate::cockpit::prepare_photo_texture(rgba,w,h,&m)?;
    write_edited_copy(&root,folder,&skin,rule,&m.asset,pixels)
}

fn write_edited_copy(root:&Path,folder:&str,skin:&Skin,rule:Option<&Rule>,asset:&str,pixels:Pixels)->Result<crate::cockpit::Template>{
    let (w,h,rgba)=pixels;
    let stage=tempfile::Builder::new().prefix(".wt-cockpit-edit-").tempdir_in(root).map_err(err)?;
    copy_tree(&skin.dir,stage.path(),0,&skin.blk,&mut 4096)?;
    let mut filename=None;
    for n in 1..=999 {
        let name=format!("studio_cockpit_edit_{n}.dds");
        match fs::OpenOptions::new().write(true).create_new(true).open(stage.path().join(&name)){
            Ok(mut f)=>{crate::cockpit::write_photo_dds(&mut f,w,h,rgba)?;filename=Some(name);break;},
            Err(e) if e.kind()==std::io::ErrorKind::AlreadyExists=>continue,
            Err(e)=>return Err(err(e)),
        }
    }
    let filename=filename.ok_or("No free texture filename.")?;
    let (start,end,source)=rule.map_or((skin.text.len(),skin.text.len(),format!("{asset}*")),|r|(r.lo,r.hi,r.from.clone()));
    let blk=format!("{}\nreplace_tex{{\n  from:t=\"{source}\"\n  to:t=\"{filename}\"\n}}\n{}",&skin.text[..start],&skin.text[end..]);
    fs::write(stage.path().join(skin.blk.file_name().ok_or("Missing source BLK.")?),blk).map_err(err)?;
    let main:String=folder.chars().scan(0,|n,c|{*n+=c.len_utf16();(*n<=185).then_some(c)}).collect();
    for n in 1..=999 {
        let name=if n==1{format!("Cockpit + {main}")}else{format!("Cockpit + {main} ({n})")};
        let dest=root.join(&name);
        if fs::symlink_metadata(&dest).is_ok(){continue;}
        match fs::rename(stage.path(),&dest){
            Ok(())=>return Ok(crate::cockpit::Template{name,path:dest.to_string_lossy().into(),texture:filename,width:w,height:h}),
            Err(_) if fs::symlink_metadata(&dest).is_ok()=>continue,
            Err(e)=>return Err(err(e)),
        }
    }
    Err("No free edited skin folder name.".into())
}

#[cfg(test)]
mod pattern_tests {
    use super::*;
    fn test_skin(source:&str)->Skin {
        Skin{
            choice:Choice{id:"fixture".into(),name:"fixture".into(),aircraft:"f-5c".into(),origin:None},
            dir:PathBuf::new(),blk:PathBuf::new(),text:source.into(),rules:parse_rules(source).unwrap(),
            cockpit:false,exterior:true,
        }
    }

    #[test] fn temporary_download_can_be_inspected_without_being_installed() {
        let game=tempfile::tempdir().unwrap();
        let live=game.path().join("UserSkins");
        let staged=game.path().join(".wtstudio-cockpit-a0b1c2_d").join("Exterior");
        fs::create_dir(&live).unwrap();
        fs::create_dir_all(&staged).unwrap();
        let exterior=r#"replace_tex{from:t="f_5a_c*" to:t="external.dds"}"#;
        fs::write(staged.join("f-5c.blk"),exterior).unwrap();
        fs::write(staged.join("external.dds"),b"exterior data").unwrap();
        let info=edit_info(&live,".wtstudio-cockpit-a0b1c2_d/Exterior",Some("f-5c")).unwrap();
        assert_eq!(info.aircraft,"f-5c");
        assert_eq!(info.name,"Exterior");
        assert!(!info.overrides);
        assert!(fs::read_dir(&live).unwrap().next().is_none());
        assert!(edit_info(&live,"../Exterior",None).is_err());
        assert!(edit_info(&live,".wtstudio-cockpit-a0b1c2_d/../Exterior",None).is_err());
        let live=root(&live).unwrap();
        let (source,folder)=edit_source(&live,".wtstudio-cockpit-a0b1c2_d/Exterior").unwrap();
        let base=editable(&source,folder,Some("f-5c")).unwrap();
        let name=write_edited_copy(&live,folder,&base,None,"f_5a_cockpit_body_c",(4,4,vec![255;64])).unwrap().name;
        assert_eq!(name,"Cockpit + Exterior");
        assert_eq!(fs::read_dir(&live).unwrap().count(),1);
        let combined=live.join(name);
        assert_eq!(fs::read(combined.join("external.dds")).unwrap().as_slice(),b"exterior data");
        assert!(image_header(&combined.join("studio_cockpit_edit_1.dds")));
        assert!(fs::read_to_string(combined.join("f-5c.blk")).unwrap().contains("f_5a_cockpit_body_c*"));
        assert_eq!(fs::read_to_string(staged.join("f-5c.blk")).unwrap(),exterior);
    }

    #[test] fn exact_exterior_colour_names_do_not_cover_other_cockpit_textures() {
        for (outer,inner) in [
            ("f_5a_c*","f_5a_cockpit_body_c"),
            ("tornado_gr1_c*","tornado_gr1_cockpit_c"),
            ("tornado_ids_de_assta1_c*","tornado_ids_de_assta1_cockpit_c"),
        ] {
            let rule=format!("replace_tex{{from:t=\"{outer}\" to:t=\"external.dds\"}}");
            let skin=test_skin(&rule);
            assert!(override_rule(&skin,inner).unwrap().is_none());
            assert!(!overlaps(&pattern(outer).unwrap(),&pattern(&format!("{inner}*")).unwrap()));
        }
    }

    #[test] fn exact_override_is_reused_and_real_broad_prefixes_remain_protected() {
        let skin=test_skin(r#"replace_tex{from:t="f_5a_c*" to:t="external.dds"} replace_tex{from:t="f_5a_cockpit_body_c*" to:t="existing.dds"}"#);
        let exact=override_rule(&skin,"f_5a_cockpit_body_c").unwrap().unwrap();
        assert_eq!(exact.to,"existing.dds");
        let broad=test_skin(r#"replace_tex{from:t="f_5a_cockpit_*" to:t="shared.dds"}"#);
        assert!(override_rule(&broad,"f_5a_cockpit_body_c").is_err());
    }
}

fn copy_project_base(from:&Path,folder:&Path,n:usize)->Result<String>{
    if !safe(from,false)||!image_header(from){return Err("The original editable cockpit texture is missing or invalid.".into());}
    let ext=from.extension().and_then(|s|s.to_str()).ok_or("Missing cockpit texture extension.")?.to_ascii_lowercase();
    for suffix in 1..=999 {
        let name=format!("studio_cockpit_base_{n}_{suffix}.{ext}");
        match fs::OpenOptions::new().create_new(true).write(true).open(folder.join(&name)){
            Ok(mut out)=>{
                std::io::copy(&mut fs::File::open(from).map_err(err)?,&mut out).map_err(err)?;
                out.sync_all().map_err(err)?;
                return Ok(name);
            },
            Err(e) if e.kind()==std::io::ErrorKind::AlreadyExists=>continue,
            Err(e)=>return Err(err(e)),
        }
    }
    Err("No free editable cockpit base filename.".into())
}
const PROJECT:&str=".wtstudio-cockpit-project.json";
const BASES:&str=".wtstudio-cockpit-bases.json";
const PROJECT_LIMIT:usize=48*1024*1024;

#[derive(Clone,serde::Serialize,serde::Deserialize)]
struct Binding { asset:String, generated:String, original:Option<(String,String)> }

#[derive(serde::Serialize,serde::Deserialize)]
struct ProjectBase { slug:String, records:Vec<Binding> }

fn bounded_file(path:&Path,limit:usize)->Result<Vec<u8>>{
    if !safe(path,false){return Err("Cockpit project file is missing or linked.".into());}
    let mut bytes=vec![];
    fs::File::open(path).map_err(err)?.take(limit as u64+1).read_to_end(&mut bytes).map_err(err)?;
    if bytes.len()>limit{return Err("Cockpit project is too large.".into());}
    Ok(bytes)
}
fn project_json(bytes:&[u8])->Result<()>{
    if bytes.len()>PROJECT_LIMIT{return Err("Cockpit project is too large.".into());}
    if !serde_json::from_slice::<serde_json::Value>(bytes).map_err(err)?.is_object(){return Err("Expected a cockpit project object.".into());}
    Ok(())
}
fn stored(s:&Skin)->Result<Option<ProjectBase>>{
    let p=s.dir.join(BASES);
    if fs::symlink_metadata(&p).is_err(){
        if fs::symlink_metadata(s.dir.join(PROJECT)).is_ok(){return Err("Missing editable cockpit base metadata.".into());}
        return Ok(None);
    }
    let base:ProjectBase=serde_json::from_slice(&bounded_file(&p,32*1024)?).map_err(err)?;
    if base.slug!=s.choice.aircraft {return Err("An editable cockpit project belongs to a different variant in this folder.".into());}
    if base.records.len()>32{return Err("Invalid editable cockpit bindings.".into());}
    let mut assets=HashSet::new();
    for b in &base.records{
        if !assets.insert(&b.asset)||!crate::cockpit::valid_slug(&b.asset)||!leaf(&b.generated)||
            !b.generated.starts_with("studio_cockpit_project_")||!b.generated.ends_with(".dds")||
            override_rule(s,&b.asset)?.is_none_or(|r|r.to!=b.generated){
            return Err("The cockpit rules have changed outside Studio; the project cannot be safely re-opened.".into());
        }
        if let Some((from,to))=&b.original{
            if !leaf(to)||pattern(from)?.0!=b.asset||from.chars().any(|c|c.is_control()||c=='"'){
                return Err("Invalid original cockpit binding.".into());
            }
        }
    }
    Ok(Some(base))
}
pub fn read_project(path:&Path,folder:&str,slug:&str)->Result<Vec<u8>>{
    let root=root(path)?;
    let (source,folder)=edit_source(&root,folder)?;
    let s=editable(&source,folder,Some(slug))?;
    if stored(&s)?.is_none(){return Ok(vec![]);}
    let bytes=bounded_file(&s.dir.join(PROJECT),PROJECT_LIMIT)?;
    project_json(&bytes)?;
    Ok(bytes)
}
fn base_rule(s:&Skin,asset:&str,project:Option<&ProjectBase>)->Result<Option<Rule>>{
    if let Some(b)=project.and_then(|p|p.records.iter().find(|r|r.asset==asset)){
        return Ok(b.original.as_ref().map(|(from,to)|Rule{lo:0,hi:0,from:from.clone(),to:to.clone(),simple:true}));
    }
    Ok(override_rule(s,asset)?.map(|r|Rule{lo:0,hi:0,from:r.from.clone(),to:r.to.clone(),simple:true}))
}
fn add_rule(text:&mut String,from:&str,to:&str){
    text.push_str(&format!("\nreplace_tex{{\n  from:t=\"{from}\"\n  to:t=\"{to}\"\n}}\n"));
}
fn can_drop_generated(dir:&Path,name:&str)->bool{
    let mut pending=vec![dir.to_owned()];
    let token=name.to_ascii_lowercase();
    while let Some(folder)=pending.pop(){
        let Ok(entries)=fs::read_dir(folder) else{return false;};
        for e in entries {
            let Ok(e)=e else{return false;};
            let p=e.path();
            if safe(&p,true){pending.push(p);}
            else if p.extension().is_some_and(|s|s.eq_ignore_ascii_case("blk")){
                let Ok(bytes)=bounded_file(&p,MAX_BLK as usize) else{return false;};
                let Ok(text)=std::str::from_utf8(&bytes) else{return false;};
                let text=text.to_ascii_lowercase();
                if text.contains(&token)||text.contains("include"){return false;}
            }
        }
    }
    true
}
pub fn save_project(game:&Path,path:&Path,folder:Option<&str>,slug:&str,mode:&str,
    masks:Vec<crate::cockpit::Mask>,project:Vec<u8>)->Result<crate::cockpit::Template>{
    if !matches!(mode,"copy"|"edit"|"reset")||!crate::cockpit::valid_slug(slug){return Err("Invalid cockpit project target.".into());}
    project_json(&project)?;
    let doc:serde_json::Value=serde_json::from_slice(&project).map_err(err)?;
    if doc["version"].as_u64()!=Some(1)||doc["aircraft"].as_str()!=Some(slug)||doc["layers"].as_array().is_none_or(|a|a.len()>96){return Err("Invalid cockpit project format or aircraft.".into());}
    let root=root(path)?;
    if game.canonicalize().map_err(err)?.join("UserSkins")!=root{return Err("Invalid Live UserSkins root.".into());}
    let origin=folder.map(|f|edit_source(&root,f)).transpose()?;
    if mode!="copy"&&origin.as_ref().is_none_or(|(p,_)|p!=&root){return Err("Choose an installed skin to update.".into());}
    let skin=origin.as_ref().map(|(p,f)|editable(p,f,Some(slug))).transpose()?;
    let old=skin.as_ref().map(stored).transpose()?.flatten();
    let allowed=crate::cockpit::resolved_names(game,slug);
    let mut remove=HashSet::new();
    let mut originals=Vec::new();
    if let Some(s)=&skin{
        if mode=="reset"{
            if allowed.is_empty(){return Err("No verified stock cockpit materials were found.".into());}
            for r in &s.rules{
                if cockpit(r)&&!allowed.iter().any(|a|pattern(&r.from).is_ok_and(|p|p.0==*a)){
                    return Err("This skin has an unrecognised cockpit mapping. Reset would be ambiguous.".into());
                }
            }
            for asset in &allowed {if let Some(r)=override_rule(s,asset)?{remove.insert(r.lo);}}
        } else if let Some(base)=&old {
            for b in &base.records{
                if let Some(r)=override_rule(s,&b.asset)?{remove.insert(r.lo);}
                if let Some((from,to))=&b.original{ originals.push((b.asset.clone(),from.clone(),to.clone())); }
            }
        }
    }
    let stage=tempfile::Builder::new().prefix(".wt-cockpit-project-").tempdir_in(&root).map_err(err)?;
    if let Some(s)=&skin{copy_tree(&s.dir,stage.path(),0,&s.blk,&mut 4096)?;}
    let mut used=HashSet::new();
    let mut records=Vec::new();
    let mut thumbnail=(String::new(),0,0);
    let mut grouped:Vec<(String,Vec<crate::cockpit::Mask>)>=vec![];
    for m in masks {
        if let Some((_,list))=grouped.iter_mut().find(|(asset,_)|asset==&m.asset){list.push(m);}
        else{grouped.push((m.asset.clone(),vec![m]));}
    }
    for (asset,mut patches) in grouped {
        let m=patches.remove(0);
        if !used.insert(asset.clone())||!allowed.contains(&asset){return Err("Unknown cockpit texture.".into());}
        let base=if mode=="reset"{None}else{skin.as_ref().map(|s|base_rule(s,&m.asset,old.as_ref())).transpose()?.flatten()};
        if let Some(s)=&skin {if let Some(r)=override_rule(s,&m.asset)?{remove.insert(r.lo);}}
        let (w,h,rgba)=if let Some(base)=&base{decode_local(&skin.as_ref().unwrap().dir,base)?}
            else{crate::cockpit::stock_image(game,slug,&m.asset)?};
        let (w,h,mut rgba)=crate::cockpit::prepare_photo_texture(rgba,w,h,&m)?;
        for patch in patches{crate::cockpit::blend_mask(&mut rgba,w,h,&patch)?;}
        let mut filename=None;
        for n in 1..=999{
            let name=format!("studio_cockpit_project_{}_{n}.dds",records.len()+1);
            let dest=stage.path().join(&name);
            match fs::OpenOptions::new().write(true).create_new(true).open(dest){
                Ok(mut f)=>{crate::cockpit::write_photo_dds(&mut f,w,h,rgba)?;filename=Some(name);break;},
                Err(e) if e.kind()==std::io::ErrorKind::AlreadyExists=>continue,
                Err(e)=>return Err(err(e)),
            }
        }
        let generated=filename.ok_or("Too many existing cockpit textures.")?;
        thumbnail=(generated.clone(),w,h);
        records.push(Binding{asset:m.asset,generated,original:base.map(|r|(r.from,r.to))});
    }
    let mut text=String::new();
    if let Some(s)=&skin{
        let mut cursor=0;
        for r in &s.rules{
            if remove.contains(&r.lo){text.push_str(&s.text[cursor..r.lo]);cursor=r.hi;}
        }
        text.push_str(&s.text[cursor..]);
    }else{text.push_str("name:t=\"user\"\n");}
    for (asset,from,to) in originals{if !used.contains(&asset){add_rule(&mut text,&from,&to);}}
    for b in &records{
        if let Some((from,_))=&b.original{add_rule(&mut text,from,&b.generated);}
        else{add_rule(&mut text,&format!("{}*",b.asset),&b.generated);}
    }
    let blk_name=skin.as_ref().and_then(|s|s.blk.file_name()).map(std::ffi::OsStr::to_owned)
        .unwrap_or_else(||std::ffi::OsString::from(format!("{slug}.blk")));
    fs::write(stage.path().join(blk_name),text).map_err(err)?;
    if let Some(old)=old{
        for b in old.records{
            let file=stage.path().join(&b.generated);
            if safe(&file,false)&&can_drop_generated(stage.path(),&b.generated){fs::remove_file(file).map_err(err)?;}
        }
    }
    fs::write(stage.path().join(PROJECT),project).map_err(err)?;
    fs::write(stage.path().join(BASES),serde_json::to_vec(&ProjectBase{slug:slug.into(),records}).map_err(err)?).map_err(err)?;
    let (texture,width,height)=thumbnail;
    if mode!="copy"{
        let existing=skin.as_ref().unwrap();
        let hold=tempfile::Builder::new().prefix(".wt-cockpit-rollback-").tempdir_in(&root).map_err(err)?;
        let previous=hold.path().join("skin");
        if !safe(&existing.dir,true){return Err("The source skin is missing or linked.".into());}
        fs::rename(&existing.dir,&previous).map_err(err)?;
        if let Err(failure)=fs::rename(stage.path(),&existing.dir){
            if let Err(rollback)=fs::rename(&previous,&existing.dir){
                let retained=hold.keep();
                return Err(format!("Swap and rollback failed: {failure}; {rollback}. Original retained at {}.",retained.display()));
            }
            return Err(err(failure));
        }
        let name=origin.as_ref().unwrap().1.to_owned();
        return Ok(crate::cockpit::Template{name:name.clone(),path:root.join(&name).to_string_lossy().into(),texture,width,height});
    }
    let name=origin.as_ref().map(|(_,f)|*f);
    let prefix=match name{
        Some(f)=>format!("Cockpit + {}",f.chars().take(90).collect::<String>()),
        None=>format!("{}-cockpit-photo",&slug[..slug.len().min(64)]),
    };
    for n in 1..=999{
        let name=if n==1{prefix.clone()}else{format!("{prefix} ({n})")};
        let dest=root.join(&name);
        if fs::symlink_metadata(&dest).is_ok(){continue;}
        match fs::rename(stage.path(),&dest){
            Ok(())=>return Ok(crate::cockpit::Template{name,path:dest.to_string_lossy().into(),texture,width,height}),
            Err(_) if fs::symlink_metadata(&dest).is_ok()=>continue,
            Err(e)=>return Err(err(e)),
        }
    }
    Err("No free cockpit project folder name.".into())
}

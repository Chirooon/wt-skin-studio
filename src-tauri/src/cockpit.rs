//! Read stock cockpit colour textures from the chosen game's local DXP archives.
//! DXP and Oodle decoding: wt-formats (MIT OR Apache-2.0), no bundled game data.
use std::{borrow::Cow, fs, io::{self, Read, Write}, path::{Path, PathBuf}};
use wt_formats::{ddsx::Texture, dxp::DxpPack};
use wt_unpack::{blk::{self, Block, Value}, vromfs::{self, Vromfs}};
type Result<T> = std::result::Result<T, String>;

pub(crate) fn valid_slug(id: &str) -> bool {
    !id.is_empty() && id.len() <= 120 && id.as_bytes()[0].is_ascii_alphanumeric()
        && id.bytes().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'_' || c == b'-')
}

pub(crate) fn skin_texture_stamp(meta:&fs::Metadata)->u128 {
    meta.modified().ok().and_then(|t|t.duration_since(std::time::UNIX_EPOCH).ok())
        .map_or(0,|t|t.as_nanos())
}
fn mark_cockpit(dir:&Path,aircraft:&str,texture:&str,kind:&str)->Result<()> {
    let m=fs::metadata(dir.join(texture)).map_err(|e|e.to_string())?;
    let marker=format!("wt-studio-cockpit-v1\n{kind}\n{aircraft}\n{texture}\n{}\n{}\n",m.len(),skin_texture_stamp(&m));
    fs::write(dir.join(".wt-studio-cockpit"),marker).map_err(|e|e.to_string())
}
fn add_unique(list: &mut Vec<String>, name: &str) {
    if valid_slug(name) && !list.iter().any(|s| s == name) { list.push(name.to_owned()); }
}

pub(crate) fn model_alias(game: &Path,id: &str)->Option<String> {
    let name=format!("gamedata/flightmodels/{id}.blk");
    for relative in ["patch/aces.vromfs.bin","aces.vromfs.bin"] {
        let path=game.join(relative);
        if !fs::metadata(&path).is_ok_and(|m|m.is_file()&&m.len()<=96*1024*1024){continue;}
        let Ok(raw)=fs::read(path) else {continue};
        let Ok(vfs)=Vromfs::parse(&raw) else {continue};
        let Some(file)=vfs.get(&name) else {continue};
        let Ok(context)=vromfs::shared_context(&vfs) else {continue};
        let Ok(unit)=blk::parse(&file.data,context.as_ref()) else {continue};
        if let Some(model)=unit.params.iter().find_map(|(k,v)|match (k.as_str(),v){
            ("model",Value::Str(s)) if valid_slug(s)=>Some(s.clone()),_=>None,
        }) {return Some(model);}
    }
    None
}

fn numbered_cockpit_atlas(name:&str)->bool {
    name.rsplit_once("_cockpit_tex").is_some_and(|(family,index)|
        valid_slug(family) && (1..=2).contains(&index.len()) &&
        index.bytes().all(|b|b.is_ascii_digit()))
}

fn legacy_cockpit_colour(model:&str,name:&str,shader:&str)->bool {
    if !model.ends_with("_cockpit") {return false;}
    if matches!(model,"h8k2_cockpit"|"h8k3_cockpit") && name=="h8k_inside" {
        return shader=="dynamic_simple";
    }
    if shader!="dynamic_masked_chrome_bump" {return false;}
    if numbered_cockpit_atlas(name) {return true;}
    if matches!(model,"a_20_cockpit"|"a_20g_30_cockpit"|"beaufort_mkviii_cockpit") {
        return name=="aircraft_inside";
    }
    if model.starts_with("do_17") || model.starts_with("hp52_hampden_") {
        return name=="aircraft_inside3_a";
    }
    if model.starts_with("stirling_mk") {return name=="aircraft_inside7_a";}
    if model=="g5n1_cockpit" {return name=="aircraft_inside2_a";}
    if model=="ar2_cockpit" || model.starts_with("sb_2m_") {return name=="ar2_detail_a";}
    if model.starts_with("er_2_") {return name=="er2_detail_a";}
    if model.starts_with("ki49_") {return name=="ki49_detail_a";}
    if model.starts_with("wellington_mk") {return name=="wellington_mk1c_detail_a";}
    if model=="h6k4_cockpit" {return name=="h6k4_tex2_c";}
    if model=="j8m1_cockpit" {
        return matches!(name,"j8m1_t1"|"j8m1_t2"|"j8m1_t3"|"j8m1_t4"|"j8m1_t6");
    }
    if model.starts_with("f_86") {
        return matches!(name,"f-86a-5_panel1_c"|"f-86a-5_panel2_c"|"f-86a-5_panel3_c"|"f-86a-5_panel4_c"|"f-86a-5_panel5_c");
    }
    if model.starts_with("mig_15") || model=="yak_30d_cockpit" {
        return matches!(name,"mig15_hull_c"|"mig15_planki_c") ||
            (model=="yak_30d_cockpit" && name=="yak30_d_cocpit_a");
    }
    if matches!(model,"hudson_mk_v_cockpit"|"a_29_hudson_cockpit") {
        return matches!(name,"hudson_mk_v_inside_a"|"hudson_mk_v_interior_c"|"a_29_hudson_interior_c");
    }
    if matches!(model,"a_36_cockpit"|"p_51_mk1a_cockpit"|"p_51_mk2_cockpit") {
        return name=="p51_panel";
    }
    if matches!(model,"he_162a_1_cockpit"|"he_162a_2_cockpit") {
        return matches!(name,"he162_cockpit_level0_d"|"he162_cockpit_level1_d"|"he162_cockpit_level2_d"|"he162_cockpit_level5_d");
    }
    if model=="a5m4_cockpit" {
        return matches!(name,"a5m4_1_c"|"a5m4_2_c"|"a5m4_3_c"|"a5m4_4_c"|"a5m4_5_c"|"a5m4_6_c"|"a5m4_7_c"|"a5m4_9_c");
    }
    false
}

pub(crate) fn material_body_names(desc: &Block)->Vec<String>{
    let Some(tex)=desc.blocks.iter().find(|b|b.name=="tex") else {return Vec::new()};
    let textures:Vec<_>=tex.params.iter().filter_map(|(k,v)|match (k.as_str(),v){
        ("tex",Value::Str(n))=>Some(texture_name(n)),_=>None,
    }).collect();
    let mut body=Vec::new(); let mut interior=Vec::new(); let mut legacy=Vec::new();
    for mat in desc.blocks.iter().filter(|b|b.name=="matR"||b.name=="matS").flat_map(|b|&b.blocks) {
        let Some(index)=mat.params.iter().find_map(|(k,v)|match (k.as_str(),v){
            ("t0",Value::Int(i)) if *i>=0=>Some(*i as usize),_=>None,
        }) else {continue};
        let Some(n)=textures.get(index).copied() else {continue};
        let shader=mat.params.iter().find_map(|(k,v)|match(k.as_str(),v){
            ("cls",Value::Str(shader))=>Some(shader.as_str()),_=>None,
        }).unwrap_or("");
        if legacy_cockpit_colour(&desc.name,n,shader){add_unique(&mut legacy,n);}

        if !(n.ends_with("_c") || n.ends_with("_a")) || ["label","lable","seat","stick","gauge","glass","hud","mfd","illum","display","counter","pylon","damage","decal","stencil","smoke","_dmg","_dm_"].iter().any(|part|n.contains(part)) {
            continue;
        }
        if n.contains("cockpit") {add_unique(&mut body,n);}
        else if n.split('_').any(|part|matches!(part,"interior"|"inside"|"inner"|"panel"|"dashboard"|"korpus"|"konsol"|"console")) {add_unique(&mut interior,n);}
    }
    for name in interior.into_iter().chain(legacy) { add_unique(&mut body,&name); }
    body
}

pub(crate) fn resolved_names(game:&Path,id:&str)->Vec<String> {
    let stems=[id.to_owned(),id.replace('-',"_")];
    let direct=|r:&Block,s:&str| { let key=format!("{s}_cockpit"); r.blocks.iter().find(|b|b.name==key).map(material_body_names).unwrap_or_default() };
    let mut descs=Vec::new();
    for relative in ["patch/content.hq/pkg_cockpits/res/dynModelDesc.bin","content.hq/pkg_cockpits/res/dynModelDesc.bin","patch/content/base/res/dynModelDesc.bin","content/base/res/dynModelDesc.bin"] {
        let path=game.join(relative);
        if !fs::metadata(&path).is_ok_and(|m|m.is_file()&&m.len()<=32*1024*1024){continue;}
        let Ok(raw)=fs::read(path) else {continue};
        let Ok(desc)=blk::parse(&raw,None) else {continue};
        for stem in &stems {
            let names=direct(&desc,stem);if !names.is_empty(){return names;}
        }
        descs.push(desc);
    }
    if let Some(alias)=model_alias(game,id){
        for desc in &descs {let names=direct(desc,&alias);if !names.is_empty(){return names;}}
    }
    // Older installations can lack material descriptions. Only exact names are safe there.
    let mut names=Vec::new();
    for stem in &stems {
        add_unique(&mut names,&format!("{stem}_cockpit_c"));
        add_unique(&mut names,&format!("{stem}_cockpit_body_c"));
        add_unique(&mut names,&format!("cockpit_{stem}_c"));
    }
    names
}

pub(crate) fn texture_name(name: &str) -> &str {
    let n = name.split('?').next().unwrap_or("").trim_end_matches('*');
    n.strip_suffix("$hq").or_else(|| n.strip_suffix("$uhq")).or_else(||n.strip_suffix("$tq")).unwrap_or(n)
}

pub(crate) fn list_packs(root: &Path) -> Vec<PathBuf> {
    let mut output = Vec::new();
    let mut dirs: Vec<_> = ["content.hq", "content", "res", "patch/content.hq", "patch/content"].into_iter().map(|p| (root.join(p),0)).collect();
    while let Some((dir, depth)) = dirs.pop() {
        if depth > 8 || output.len() >= 16_000 { break; }
        let Ok(meta) = fs::symlink_metadata(&dir) else { continue };
        if !regular_dir(&meta) { continue; }
        let Ok(entries) = fs::read_dir(dir) else { continue };
        for entry in entries.flatten() {
            if let Ok(ty) = entry.file_type() {
                if ty.is_dir() {
                    if depth < 8 { dirs.push((entry.path(),depth + 1)); }
                } else if ty.is_file() && entry.file_name().to_string_lossy().to_ascii_lowercase().ends_with(".dxp.bin") {
                    output.push(entry.path());
                }
            }
        }
    }
    output
}

fn regular_dir(meta: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        // Junctions and other reparse points are not ordinary directories.
        if meta.file_attributes() & 0x400 != 0 { return false; }
    }
    meta.is_dir() && !meta.file_type().is_symlink()
}

pub(crate) fn read_description(path: &Path) -> io::Result<Vec<u8>> {
    let mut f = fs::File::open(path)?;
    let mut head = [0u8;16]; f.read_exact(&mut head)?;
    let u32at = |i| u32::from_le_bytes(head[i..i+4].try_into().unwrap());
    let n = u32at(12) as usize;
    if &head[..4] != b"DxP2" || u32at(4) != 2 || !(48..=8 * 1024 * 1024).contains(&n) {
        return Err(io::Error::new(io::ErrorKind::InvalidData, "Unknown texture pack"));
    }
    let mut dump = vec![0;16+n]; dump[..16].copy_from_slice(&head); f.read_exact(&mut dump[16..])?;
    Ok(dump)
}

fn dds_top(tex: &Texture) -> Result<(Vec<u8>, Cow<'_,[u8]>)> {
    let (w,h) = (tex.width(),tex.height());
    if w == 0 || h == 0 || w > 8192 || h > 8192 || tex.header.is_cubemap() || tex.header.is_volume() {
        return Err("This cockpit texture is not a supported 2D image.".into());
    }
    let fmt = tex.header.d3d_format.to_le_bytes();
    let block = match &fmt { b"DXT1" => 8, b"DXT3"|b"DXT5" => 16, _ => 0 };
    let bc7=&fmt==b"BC7 ";
    let (flags,pitch,top) = if block > 0 {
        let n = w.div_ceil(4)*h.div_ceil(4)*block;
        (0x81007,n,n)
    } else if bc7 || matches!(tex.header.d3d_format,21|22|32|33) {
        (0x100f,w*4,w*h*4)
    } else { return Err(format!("Unsupported cockpit colour format: {}",tex.header.format_name())); };
    let data=if bc7 {
        let mut pixels=tex.to_rgba().map_err(|e|e.to_string())?;
        for p in pixels.chunks_exact_mut(4){p.swap(0,2);}
        Cow::Owned(pixels)
    }else{Cow::Borrowed(tex.data.get(..top as usize).ok_or("Incomplete cockpit texture.")?)};
    let mut dds = vec![0;128]; dds[..4].copy_from_slice(b"DDS ");
    let mut put = |offset: usize,n:u32| dds[offset..offset+4].copy_from_slice(&n.to_le_bytes());
    put(4,124); put(8,flags); put(12,h); put(16,w); put(20,pitch); put(28,1); put(76,32);
    if block > 0 { put(80,4); put(84,tex.header.d3d_format); }
    else {
        let bgra=bc7||matches!(tex.header.d3d_format,21|22);
        let alpha=bc7||matches!(tex.header.d3d_format,21|32);
        put(80,if alpha {0x41} else {0x40}); put(88,32);
        put(92,if bgra {0x00ff0000} else {0xff});
        put(96,0x0000ff00); put(100,if bgra {0xff} else {0x00ff0000}); if alpha {put(104,0xff000000);}
    }
    put(108,0x1000);
    Ok((dds,data))
}

#[derive(serde::Serialize)]
pub struct Template {
    pub name:String, pub path:String, pub texture:String, pub width:u32, pub height:u32,
}

pub fn create(game:&Path, skins:&Path, id:&str) -> Result<Template> {
    if !valid_slug(id) { return Err("Choose a valid aircraft first.".into()); }
    let game=game.canonicalize().map_err(|_|"War Thunder folder is not available.")?;
    let meta=fs::symlink_metadata(skins).map_err(|_|"UserSkins is not available.")?;
    if !regular_dir(&meta) { return Err("UserSkins cannot be a shortcut or linked folder.".into()); }
    let skins=skins.canonicalize().map_err(|e|e.to_string())?;
    if skins != game.join("UserSkins") { return Err("UserSkins is not inside the selected game folder.".into()); }
    let names=resolved_names(&game,id);
    let packs=list_packs(&game);
    let is_cockpit_pack=|p:&Path| p.components().any(|c|c.as_os_str()=="pkg_cockpits" || c.as_os_str()=="pkg_cockpits_aircrafts");
    let (cockpit_packs,other_packs):(Vec<_>,Vec<_>)=packs.into_iter().partition(|p|is_cockpit_pack(p));
    let mut matches=Vec::new();
    // Prefer dedicated cockpit packs before reading unrelated texture archives.
    for group in [cockpit_packs,other_packs] {
    for path in group {
        if !fs::symlink_metadata(&path).is_ok_and(|m| m.is_file() && !m.file_type().is_symlink()) { continue; }
        let Ok(desc)=read_description(&path) else {continue};
        let Ok(pack)=DxpPack::parse(&desc) else {continue};
        for (i,e) in pack.entries.iter().enumerate() {
            let Some(rank)=names.iter().position(|v|v==texture_name(&e.name)) else {continue};
            if e.header.is_empty() || e.header.width<128 || e.header.height<128 {continue;}
            let resolution=u32::from(e.header.width)*u32::from(e.header.height);
            matches.push((std::cmp::Reverse(resolution),rank,path.clone(),i));
        }
    }
        if !matches.is_empty() { break; }
    }
    matches.sort_unstable();
    if matches.is_empty() {
        return Err("No matching cockpit colour texture was found in this installation. The cockpit pack may be missing, or this aircraft may share a cockpit not yet mapped by Skin Studio.".into());
    }
    let mut reason=None;
    for (_,_,path,i) in matches {
        let extracted=(|| {
            if fs::metadata(&path).map_err(|e|e.to_string())?.len()>256*1024*1024 {return Err("Texture archive is too large.".into());}
            let raw=fs::read(path).map_err(|e|e.to_string())?;
            let pack=DxpPack::parse(&raw).map_err(|e|e.to_string())?;
            let entry=pack.entries.get(i).ok_or("Texture pack changed; try again.")?;
            let name=texture_name(&entry.name).to_owned();
            if !names.contains(&name) {return Err("Texture pack changed; try again.".into());}
            let texture=pack.texture(i).map_err(|e|e.to_string())?;
            Ok((name,texture))
        })();
        let (asset,tex)=match extracted {Ok(v)=>v,Err(e)=>{reason=Some(e);continue}};
        let (header,surface)=match dds_top(&tex){Ok(v)=>v,Err(e)=>{reason=Some(e);continue}};
        let staged=tempfile::Builder::new().prefix(".cockpit-stage-").tempdir_in(&skins).map_err(|e|e.to_string())?;
        let filename=format!("{asset}.dds");
        let mut f=fs::File::create(staged.path().join(&filename)).map_err(|e|e.to_string())?;
        f.write_all(&header).and_then(|_|f.write_all(&surface)).and_then(|_|f.sync_all()).map_err(|e|e.to_string())?;
        drop(f);
        let blk=format!(r#"name:t="user"

replace_tex{{
  from:t="{asset}*"
  to:t="{filename}"
}}
"#);
        fs::write(staged.path().join(format!("{id}.blk")),blk).map_err(|e|e.to_string())?;
        mark_cockpit(staged.path(),id,&filename,"template")?;
        for version in 1..=99 {
            let prefix=&id[..id.len().min(64)];
            let name=if version==1 {format!("{prefix}-cockpit")} else {format!("{prefix}-cockpit-{version}")};
            let path=skins.join(&name);
            if fs::symlink_metadata(&path).is_ok(){continue;}
            match fs::rename(staged.path(),&path) {
                Ok(())=>return Ok(Template{name,path:path.to_string_lossy().into(),texture:filename,width:tex.width(),height:tex.height()}),
                Err(_) if path.exists()=>continue,
                Err(e)=>return Err(e.to_string()),
            }
        }
        return Err("Too many existing cockpit template folders.".into());
    }
    Err(format!("The stock cockpit texture was found but could not be exported: {}",reason.unwrap_or_else(||"unknown format".into())))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn legacy_panels_require_the_exact_family_and_stock_shader() {
        let shader="dynamic_masked_chrome_bump";
        assert!(legacy_cockpit_colour("fw_190a_5_cockpit","fw_190a_5_cockpit_tex2",shader));
        assert!(legacy_cockpit_colour("f_86f25_cockpit","f-86a-5_panel3_c",shader));
        assert!(legacy_cockpit_colour("mig_15bis_nr23_cockpit","mig15_hull_c",shader));
        assert!(!legacy_cockpit_colour("fw_190a_5_cockpit","fw_190a_5_cockpit_tex2","dynamic_illum"));
        assert!(!legacy_cockpit_colour("f_86f25_cockpit","f-86a-5_gunsight_c",shader));
        assert!(!legacy_cockpit_colour("f_86f25_cockpit","f_86_c",shader));
        assert!(!legacy_cockpit_colour("mig_15bis_nr23_cockpit","mig15_equip1_tr_c",shader));
        assert!(!legacy_cockpit_colour("other_cockpit","f-86a-5_panel3_c",shader));
    }

    #[test] fn numbered_and_historical_interior_slots_are_not_exterior_or_glass() {
        let shader="dynamic_masked_chrome_bump";
        assert!(legacy_cockpit_colour("bf_109g_14_cockpit","bf109g_6_cockpit_tex02",shader));
        assert!(legacy_cockpit_colour("ta_152h_1_cockpit","fw_190d_12_cockpit_tex3",shader));
        assert!(legacy_cockpit_colour("hudson_mk_v_cockpit","hudson_mk_v_inside_a",shader));
        assert!(legacy_cockpit_colour("p_51_mk2_cockpit","p51_panel",shader));
        assert!(legacy_cockpit_colour("yak_30d_cockpit","yak30_d_cocpit_a",shader));
        assert!(!legacy_cockpit_colour("bf_109g_14","bf109g_6_cockpit_tex02",shader));
        assert!(!legacy_cockpit_colour("b5n2_cockpit","b5n2_cockpit_tex05_dmg",shader));
        assert!(!legacy_cockpit_colour("b5n2_cockpit","b5n2_cockpit_tex05","dynamic_masked_glass_chrome"));
        assert!(!legacy_cockpit_colour("a5m4_cockpit","a5m4_a",shader));
        assert!(!legacy_cockpit_colour("he_162a_1_cockpit","he162_cockpit_level3_d",shader));
        assert!(!legacy_cockpit_colour("hudson_mk_v_cockpit","hudson_mk_v_raf_a",shader));
    }

    #[test] fn shared_cabin_surfaces_are_aircraft_and_shader_scoped() {
        let shader="dynamic_masked_chrome_bump";
        assert!(legacy_cockpit_colour("a_20_cockpit","aircraft_inside",shader));
        assert!(legacy_cockpit_colour("do_17z_7_cockpit","aircraft_inside3_a",shader));
        assert!(legacy_cockpit_colour("stirling_mk3_cockpit","aircraft_inside7_a",shader));
        assert!(legacy_cockpit_colour("h8k3_cockpit","h8k_inside","dynamic_simple"));
        assert!(!legacy_cockpit_colour("a_20_cockpit","douglas_a_20g_25_usaaf_totvd_c",shader));
        assert!(!legacy_cockpit_colour("a_20_cockpit","aircraft_inside3_a",shader));
        assert!(!legacy_cockpit_colour("other_cockpit","aircraft_inside",shader));
        assert!(legacy_cockpit_colour("ar2_cockpit","ar2_detail_a",shader));
        assert!(legacy_cockpit_colour("sb_2m_103_cockpit","ar2_detail_a",shader));
        assert!(legacy_cockpit_colour("wellington_mk10_cockpit","wellington_mk1c_detail_a",shader));
        assert!(legacy_cockpit_colour("h6k4_cockpit","h6k4_tex2_c",shader));
        assert!(!legacy_cockpit_colour("wellington_mk10_cockpit","wellington_mk10_a",shader));
        assert!(!legacy_cockpit_colour("sb_2m_103_cockpit","er2_detail_a",shader));
        assert!(!legacy_cockpit_colour("h6k4_cockpit","h6k4_tex1_c",shader));
        assert!(!legacy_cockpit_colour("j8m1_cockpit","j8m1_t5","dynamic_masked_glass_chrome"));
    }

    #[test] fn exact_and_verified_shared_names_only() {
        assert!(valid_slug("f-5c")); assert!(!valid_slug("../f-5c"));
        assert!(!valid_slug("f-5c.dds")); assert_eq!(texture_name("tornado_gr1_cockpit_c$hq*?srgb=1"),"tornado_gr1_cockpit_c");
        assert_eq!(texture_name("f_5a_cockpit_body_c$tq*"),"f_5a_cockpit_body_c");
    }

    #[test] #[ignore="requires local War Thunder installation"] fn resolves_legacy_and_bomber_cockpit_atlases() {
        let game=PathBuf::from(std::env::var("WT_TEST_ROOT").unwrap());
        for (id,asset) in [
            ("b-29","b_29_inner_c"),
            ("j2m2","mitsubishi_j2m2_cockpit_body_a"),
            ("me-262a-1a","me_262a_panel_c"),
            ("il-2i","il_2_panel_41_c"),
        ] {
            assert!(resolved_names(&game,id).iter().any(|name|name==asset),"{id}: {asset}");
            let (w,h,bytes)=stock_image(&game,id,asset).unwrap_or_else(|e|panic!("{id}: {e}"));
            assert!(w>0 && h>0 && bytes.len()==(w*h*4) as usize);
        }
        let names=resolved_names(&game,"b-29");
        assert!(!names.iter().any(|n|n=="b_29_c"||n.contains("gauges")));
    }

    #[test] #[ignore="requires local War Thunder installation"] fn exports_real_cockpit_archive() {
        let source=PathBuf::from(std::env::var("WT_TEST_ROOT").unwrap());
        let sandbox=tempfile::tempdir().unwrap();
        let game=sandbox.path();
        let paths=["tornado_gr1-hq.dxp.bin","tornado_f3-hq.dxp.bin","f_5-hq.dxp.bin","spitfire-hq.dxp.bin"];
        let sub="content.hq/pkg_cockpits/res/pkg_cockpits_aircrafts";
        fs::create_dir_all(game.join(sub)).unwrap();
        let skins=game.join("UserSkins");fs::create_dir(&skins).unwrap();
        for p in paths {fs::copy(source.join(sub).join(p),game.join(sub).join(p)).unwrap();}
        fs::copy(source.join("aces.vromfs.bin"),game.join("aces.vromfs.bin")).unwrap();
        let desc="content.hq/pkg_cockpits/res/dynModelDesc.bin";
        fs::copy(source.join(desc),game.join(desc)).unwrap();
        let a=create(game,&skins,"tornado_ids_de_mfg").unwrap();
        let b=create(game,&skins,"tornado_ids_de_mfg").unwrap();
        let c=create(game,&skins,"tornado_f3").unwrap();
        assert_eq!(a.texture,"tornado_gr1_cockpit_c.dds");
        assert_eq!(c.texture,"tornado_f3_cockpit_c.dds");
        let f5=create(game,&skins,"f-5c").unwrap();
        assert_eq!(f5.texture,"f_5a_cockpit_body_c.dds");
        let spit=create(game,&skins,"spitfire_mk1").unwrap();
        assert_eq!(spit.texture,"spitfire_mk2_cockpit_c.dds");
        assert_eq!(a.width,4096); assert_eq!(a.height,4096);
        assert!(a.name.ends_with("-cockpit")&&b.name.ends_with("-cockpit-2"));
        let header=fs::read(Path::new(&a.path).join(&a.texture)).unwrap();
        assert_eq!(header.len(),128+8_388_608);assert_eq!(&header[..4],b"DDS ");
        let blk=fs::read_to_string(Path::new(&a.path).join("tornado_ids_de_mfg.blk")).unwrap();
        assert!(blk.contains(r#"from:t="tornado_gr1_cockpit_c*""#));
        assert!(create(game,&skins,"a_nonexistent_aircraft").is_err());
    }
}

pub struct Mask {
    pub asset: String,
    pub stock_width: u32,
    pub stock_height: u32,
    pub x: u32,
    pub y: u32,
    pub width: u32,
    pub height: u32,
    pub rgba: Vec<u8>,
}

pub(crate) fn stock_image(game: &Path, id: &str, asset: &str) -> Result<(u32, u32, Vec<u8>)> {
    let names = resolved_names(game, id);
    if !names.iter().any(|name|name == asset) {
        return Err("That texture is not a verified cockpit body texture for this aircraft.".into());
    }
    let packs = list_packs(game);
    let groups = packs.into_iter().partition::<Vec<_>,_>(|p|
        p.components().any(|c|c.as_os_str()=="pkg_cockpits" || c.as_os_str()=="pkg_cockpits_aircrafts"));
    for group in [groups.0, groups.1] {
        let mut choices=Vec::new();
        for p in group {
            if !fs::symlink_metadata(&p).is_ok_and(|m|m.is_file()&&!m.file_type().is_symlink()){continue;}
            let Ok(desc)=read_description(&p) else{continue};
            let Ok(pack)=DxpPack::parse(&desc) else{continue};
            for (i,e) in pack.entries.iter().enumerate() {
                if texture_name(&e.name)==asset && !e.header.is_empty() && e.header.width<=8192 && e.header.height<=8192 {
                    let patch = p.strip_prefix(game).is_ok_and(|p|p.starts_with("patch"));
                    choices.push((std::cmp::Reverse((u32::from(e.header.width)*u32::from(e.header.height),patch)),p.clone(),i));
                }
            }
        }
        choices.sort_unstable();
        for (_,p,i) in choices {
            let Ok(raw)=wt_unpack::vehicle::map(&p) else { continue; };
            let Ok(pack)=DxpPack::parse(&raw) else { continue; };
            if pack.entries.get(i).is_none_or(|e|texture_name(&e.name)!=asset){continue;}
            let Ok(tex)=pack.texture(i) else{continue;};
            if let Ok(pixels)=tex.to_rgba(){return Ok((tex.width(),tex.height(),pixels));}
        }
    }
    Err("The original cockpit texture could not be decoded.".into())
}

// The photo was projected at the requested atlas size, not enlarged after baking.
pub(crate) fn prepare_photo_texture(stock: Vec<u8>, w: u32, h: u32, m: &Mask) -> Result<(u32,u32,Vec<u8>)> {
    let (mw,mh) = (m.stock_width,m.stock_height);
    if w == 0 || h == 0 || w > 8192 || h > 8192 || stock.len() != (w as usize)*(h as usize)*4 {
        return Err("Invalid base cockpit texture.".into());
    }
    let mut rgba = if (w,h) == (mw,mh) { stock } else {
        let scale=mw.checked_div(w).filter(|s|s.is_power_of_two() && *s>1)
            .filter(|s|w.checked_mul(*s)==Some(mw)&&h.checked_mul(*s)==Some(mh))
            .filter(|_|mw.max(mh)<=4096)
            .ok_or("The projected photo does not match the cockpit atlas.")? as usize;
        let mut out = vec![0u8; (mw as usize)*(mh as usize)*4];
        let (w,h) = (w as usize,h as usize);
        let coordinates=|n:usize, count:usize| (0..n).map(|p|{
            let x=(p as f32+0.5)/scale as f32-0.5;
            let a=x.floor() as isize;
            let clamp=|i:isize|i.clamp(0,count as isize-1) as usize;
            (clamp(a),clamp(a+1),x-x.floor())
        }).collect::<Vec<_>>();
        let xs=coordinates(mw as usize,w);
        let ys=coordinates(mh as usize,h);
        for (y,&(y0,y1,fy)) in ys.iter().enumerate(){
            for (x,&(x0,x1,fx)) in xs.iter().enumerate(){
                let (p,a,b,d) = ((y0*w+x0)*4,(y0*w+x1)*4,(y1*w+x0)*4,(y1*w+x1)*4);
                let target = (y*mw as usize+x)*4;
                for c in 0..3 {
                    let top=f32::from(stock[p+c])*(1.0-fx)+f32::from(stock[a+c])*fx;
                    let bottom=f32::from(stock[b+c])*(1.0-fx)+f32::from(stock[d+c])*fx;
                    out[target+c]=(top*(1.0-fy)+bottom*fy).round() as u8;
                }
                out[target+3]=stock[((y/scale)*w+x/scale)*4+3];
            }
        }
        out
    };
    blend_mask(&mut rgba,mw,mh,m)?;
    Ok((mw,mh,rgba))
}

#[cfg(test)]
#[test]
fn photo_atlas_can_add_detail_without_interpolating_the_stock_material_mask() {
    let stock = vec![10,20,30,7, 40,50,60,201];
    let mut m = Mask{asset:"test".into(),stock_width:4,stock_height:2,x:1,y:0,width:1,height:1,rgba:vec![220,210,200,255]};
    let (w,h,result) = prepare_photo_texture(stock.clone(),2,1,&m).unwrap();
    assert_eq!((w,h),(4,2));
    assert_eq!(&result[4..8],&[220,210,200,7]);
    assert_eq!(result.chunks_exact(4).map(|p|p[3]).collect::<Vec<_>>(),[7,7,201,201,7,7,201,201]);
    m.stock_width=16;
    m.stock_height=8;
    let (w,h,result)=prepare_photo_texture(stock.clone(),2,1,&m).unwrap();
    assert_eq!((w,h),(16,8));
    for row in result.chunks_exact(16*4){
        assert!(row[..8*4].chunks_exact(4).all(|p|p[3]==7));
        assert!(row[8*4..].chunks_exact(4).all(|p|p[3]==201));
    }
    m.stock_width=3;
    assert!(prepare_photo_texture(stock,2,1,&m).is_err());
}

pub(crate) fn blend_mask(stock: &mut [u8], w: u32, h: u32, m: &Mask) -> Result<()> {
    if w!=m.stock_width || h!=m.stock_height || !(1..=8192).contains(&w) || !(1..=8192).contains(&h) ||
        stock.len() != (w as usize)*(h as usize)*4 ||
        m.x>=w || m.y>=h || m.width==0 || m.height==0 || m.width>w-m.x || m.height>h-m.y ||
        m.rgba.len()!=(m.width as usize)*(m.height as usize)*4
    { return Err("The projected photo does not match the stock cockpit texture.".into()); }
    let lin = srgb_levels();
    let mut changed=false;
    for row in 0..m.height as usize {
        let offset=((row+m.y as usize)*w as usize+m.x as usize)*4;
        let src=&m.rgba[row*m.width as usize*4..(row+1)*m.width as usize*4];
        for (src,dst) in src.chunks_exact(4).zip(stock[offset..].chunks_exact_mut(4)) {
            if src[3]==0{continue;}
            if src[3]==255 {
                dst[..3].copy_from_slice(&src[..3]);
            } else {
                let a=f32::from(src[3])/255.0;
                for c in 0..3 {
                    let v=lin[src[c] as usize]*a+lin[dst[c] as usize]*(1.0-a);
                    dst[c]=nearest_srgb(&lin,v);
                }
            }
            // Stock alpha may be a material mask. Never replace it with photo alpha.
            changed=true;
        }
    }
    if !changed{return Err("No visible photo pixels to save.".into());}
    Ok(())
}

fn srgb_levels() -> [f32;256] {
    std::array::from_fn(|i| {
        let c = i as f32 / 255.0;
        if c <= 0.04045 { c / 12.92 } else { ((c + 0.055) / 1.055).powf(2.4) }
    })
}
fn nearest_srgb(lin: &[f32;256], v: f32) -> u8 {
    let n=lin.partition_point(|&level| level<v);
    if n==0 {0} else if n==256 {255} else if v-lin[n-1]<lin[n]-v {(n-1) as u8} else {n as u8}
}

// Append a full mip chain to preserve photo detail up close and avoid shimmer at a distance.
// Samples are averaged in linear light (alpha is a material mask, not color).
fn write_mips(out: &mut impl Write, bgra: &[u8], mut w: usize, mut h: usize) -> io::Result<()> {
    out.write_all(bgra)?;
    let mut previous = Cow::Borrowed(bgra);
    let lin=srgb_levels();
    while w > 1 || h > 1 {
        let (nw, nh) = ((w / 2).max(1), (h / 2).max(1));
        let mut mip = vec![0u8; nw * nh * 4];
        for y in 0..nh {
            for x in 0..nw {
                let mut color = [0.0f32; 4];
                let (x0, x1) = (x*w/nw, (x+1)*w/nw);
                let (y0, y1) = (y*h/nh, (y+1)*h/nh);
                for sy in y0..y1 {
                    for sx in x0..x1 {
                        let p = (sy*w+sx)*4;
                        for c in 0..3 { color[c] += lin[previous[p+c] as usize]; }
                        color[3] += previous[p+3] as f32;
                    }
                }
                let n = ((x1-x0)*(y1-y0)) as f32;
                let p = (y*nw+x)*4;
                for c in 0..3 {
                    mip[p+c] = nearest_srgb(&lin,color[c]/n);
                }
                mip[p+3] = (color[3]/n).round() as u8;
            }
        }
        out.write_all(&mip)?;
        previous = Cow::Owned(mip);
        (w,h) = (nw,nh);
    }
    Ok(())
}

#[cfg(test)]
#[test]
fn photo_mips_include_all_odd_edge_pixels_and_keep_the_top_level() {
    let source=[0,0,0,0, 0,0,0,127, 255,255,255,255];
    let mut bytes=Vec::new();
    write_mips(&mut bytes,&source,3,1).unwrap();
    assert_eq!(&bytes[..source.len()],&source);
    assert_eq!(&bytes[source.len()..],&[156,156,156,127]);
}

pub(crate) fn write_photo_dds(f:&mut fs::File,w:u32,h:u32,mut rgba:Vec<u8>)->Result<()> {
    let mut header=[0u8;128];
    header[..4].copy_from_slice(b"DDS ");
    let mip_count = w.max(h).ilog2()+1;
    let (flags,caps) = if mip_count>1 {(0x2100f,0x401008)} else {(0x100f,0x1000)};
    for (offset,n) in [(4,124),(8,flags),(12,h),(16,w),(20,w*4),(28,mip_count),(76,32),(80,0x41),
        (88,32),(92,0xff0000),(96,0xff00),(100,0xff),(104,0xff000000),(108,caps)] {
        header[offset..offset+4].copy_from_slice(&n.to_le_bytes());
    }
    for p in rgba.chunks_exact_mut(4){p.swap(0,2);}
    f.write_all(&header).and_then(|_|write_mips(f,&rgba,w as usize,h as usize)).and_then(|_|f.sync_all()).map_err(|e|e.to_string())
}

pub fn save_photo(game: &Path, skins: &Path, id: &str, m: Mask) -> Result<Template> {
    if !valid_slug(id)||!valid_slug(&m.asset){return Err("Select a valid aircraft and cockpit material.".into());}
    let game=game.canonicalize().map_err(|e|e.to_string())?;
    if !fs::symlink_metadata(skins).is_ok_and(|meta| regular_dir(&meta)){return Err("Live UserSkins is not a regular folder.".into());}
    let skins=skins.canonicalize().map_err(|e|e.to_string())?;
    if skins!=game.join("UserSkins"){return Err("The destination is outside Live UserSkins.".into());}
    let (w,h,rgba)=stock_image(&game,id,&m.asset)?;
    let (w,h,rgba)=prepare_photo_texture(rgba,w,h,&m)?;
    let staged=tempfile::Builder::new().prefix(".cockpit-photo-stage-").tempdir_in(&skins).map_err(|e|e.to_string())?;
    let filename=format!("{}.dds",m.asset);
    let mut f=fs::File::create(staged.path().join(&filename)).map_err(|e|e.to_string())?;
    write_photo_dds(&mut f,w,h,rgba)?;
    drop(f);
    let blk=format!("name:t=\"user\"\n\nreplace_tex{{\n  from:t=\"{}*\"\n  to:t=\"{filename}\"\n}}\n",m.asset);
    fs::write(staged.path().join(format!("{id}.blk")),blk).map_err(|e|e.to_string())?;
        mark_cockpit(staged.path(),id,&filename,"photo")?;
    for n in 1..=99 {
        let prefix=&id[..id.len().min(64)];
        let name=if n==1{format!("{prefix}-cockpit-photo")}else{format!("{prefix}-cockpit-photo-{n}")};
        let path=skins.join(&name);
        if fs::symlink_metadata(&path).is_ok(){continue;}
        match fs::rename(staged.path(),&path) {
            Ok(())=>return Ok(Template{name,path:path.to_string_lossy().into(),texture:filename,width:w,height:h}),
            Err(_) if path.exists()=>continue,
            Err(e)=>return Err(e.to_string()),
        }
    }
    Err("Too many existing cockpit photo folders.".into())
}

#[cfg(test)]
#[test]
fn photo_blend_preserves_original_alpha_and_unpainted_texels() {
    let mut stock=vec![10,20,30,123,40,50,60,37,70,80,90,221];
    let mut m=Mask{asset:"test".into(),stock_width:3,stock_height:1,x:1,y:0,width:1,height:1,rgba:vec![100,120,160,128]};
    blend_mask(&mut stock,3,1,&m).unwrap();
    assert_eq!(stock,[10,20,30,123,77,93,123,37,70,80,90,221]);
    m.x=3;
    assert!(blend_mask(&mut stock,3,1,&m).is_err());
}

//! Load the Live client's actual cockpit mesh, UVs and stock materials.
use crate::cockpit::{valid_slug, model_alias, read_description, list_packs, texture_name};
use serde_json::{json, Value};
use std::{collections::{HashMap, HashSet}, fs, path::{Path, PathBuf}, sync::Arc};
use wt_formats::{dynmodel::DynModel, dxp::DxpPack, grp::{GrpPack, class_id}};
use wt_unpack::{blk::{self, Value as BValue}, vehicle::{self, TextureIndex}};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;

const DIRS: [&str; 4] = [
    "patch/content.hq/pkg_cockpits/res",
    "content.hq/pkg_cockpits/res",
    "patch/content/base/res",
    "content/base/res",
];

fn leaf(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok_and(|m| !m.file_type().is_symlink() && m.is_file())
}

fn name_ok(s: &str) -> bool {
    !s.is_empty() && s.len() <= 180 && !s.starts_with('.') &&
        s.bytes().all(|b| b.is_ascii_alphanumeric() || b"_.-".contains(&b))
}

fn resize_preview_png(bytes:Vec<u8>, limit:u32)->Result<Vec<u8>> {
    let mut decoder=png::Decoder::new(std::io::Cursor::new(&bytes));
    decoder.set_transformations(png::Transformations::EXPAND | png::Transformations::STRIP_16);
    let mut reader=decoder.read_info()?;
    let width=reader.info().width;
    let height=reader.info().height;
    if width.max(height)<=limit {return Ok(bytes);}
    if width.max(height)>8192 {return Err("Cockpit preview texture dimensions exceed 8K".into());}
    let mut raw=vec![0;reader.output_buffer_size().ok_or("Invalid PNG size")?];
    let frame=reader.next_frame(&mut raw)?;
    let channels=frame.color_type.samples();
    let w=(width*limit/width.max(height)).max(1);
    let h=(height*limit/width.max(height)).max(1);
    let mut out=vec![0;w as usize*h as usize*channels];
    let masked=matches!(frame.color_type,png::ColorType::Rgba|png::ColorType::GrayscaleAlpha);
    for y in 0..h {
        let y0=y*height/h;
        let y1=((y+1)*height/h).max(y0+1);
        for x in 0..w {
            let x0=x*width/w;
            let x1=((x+1)*width/w).max(x0+1);
            let mut sum=[0u32;4];
            let mut weights=0u32;
            let mut count=0u32;
            for sy in y0..y1 {
                for sx in x0..x1 {
                    let i=sy as usize*frame.line_size+sx as usize*channels;
                    let weight=if masked {u32::from(raw[i+channels-1])} else {1};
                    for c in 0..channels {
                        sum[c]+=u32::from(raw[i+c])*if masked && c+1==channels {1} else {weight};
                    }
                    weights+=weight;
                    count+=1;
                }
            }
            let i=(y*w+x) as usize*channels;
            for c in 0..channels {
                let total=if masked && c+1==channels {count}else{weights};
                out[i+c]=if total>0 {((sum[c]+total/2)/total) as u8}else{0};
            }
        }
    }
    let mut result=Vec::new();
    {
        let mut encoder=png::Encoder::new(&mut result,w,h);
        encoder.set_color(frame.color_type);
        encoder.set_depth(png::BitDepth::Eight);
        encoder.write_header()?.write_image_data(&out)?;
    }
    Ok(result)
}

fn glb(doc_path: &Path, stocks: &[Option<String>], sources: &[Option<String>], model: &str) -> Result<Vec<u8>> {
    let dir = doc_path.parent().ok_or("Missing model directory")?;
    let read = |s: &str| -> Result<Vec<u8>> {
        if !name_ok(s) { return Err("Invalid model asset name".into()); }
        let p = dir.join(s);
        if fs::metadata(&p)?.len() > 96 * 1024 * 1024 { return Err("Model asset too large".into()); }
        Ok(fs::read(p)?)
    };
    let mut doc: Value = serde_json::from_slice(&fs::read(doc_path)?)?;
    let mut bin = read(doc["buffers"][0]["uri"].as_str().ok_or("Missing model buffer")?)?;
    let mut views = doc["bufferViews"].as_array().cloned().ok_or("Missing model buffer views")?;
    let texture_sources=doc["textures"].as_array().into_iter().flatten().map(|t|t["source"].as_u64()).collect::<Vec<_>>();
    let images=doc["images"].as_array_mut().ok_or("Missing model images")?;
    let paths:Vec<_>=images.iter().map(|img|{
        let name=img["uri"].as_str().filter(|s|name_ok(s)).ok_or("Invalid model image name")?;
        Ok(dir.join(name))
    }).collect::<Result<_>>()?;
    let cap=120usize*1024*1024;
    let predicted=paths.iter().try_fold(bin.len(),|size,path| -> Result<usize>{
        Ok(size.saturating_add(usize::try_from(fs::metadata(path)?.len())?).saturating_add(4))
    })?;
    let limit=if predicted>cap {
        let max_side=((cap.saturating_sub(bin.len())/paths.len().max(1)/4) as f64).sqrt() as u32;
        Some(max_side.clamp(128,2048))
    }else{None};
    let mut image_sizes=Vec::with_capacity(images.len());
    for img in images {
        let mut data = read(img["uri"].as_str().ok_or("Missing image name")?)?;
        let size=data.get(16..24).filter(|_|data.starts_with(b"\x89PNG\r\n\x1a\n")).map(|d|(u32::from_be_bytes(d[..4].try_into().unwrap()),u32::from_be_bytes(d[4..].try_into().unwrap())));
        image_sizes.push(size);
        if let Some(size)=limit {data=resize_preview_png(data,size)?;}
        bin.resize(bin.len().next_multiple_of(4), 0);
        views.push(json!({"buffer":0, "byteOffset":bin.len(), "byteLength":data.len()}));
        *img = json!({"bufferView":views.len()-1, "mimeType":"image/png"});
        bin.extend(data);
        if bin.len() > 128 * 1024 * 1024 { return Err("Cockpit preview exceeds 128 MB".into()); }
    }
    doc["bufferViews"] = json!(views);
    doc["buffers"] = json!([{"byteLength":bin.len()}]);
    doc["scenes"][0]["extras"] = json!({"stockCockpit":model});
    if let Some(materials) = doc["materials"].as_array_mut() {
        for ((mat, asset), src) in materials.iter_mut().zip(stocks).zip(sources) {
            let size=mat["pbrMetallicRoughness"]["baseColorTexture"]["index"].as_u64()
                .and_then(|i|texture_sources.get(i as usize).copied().flatten())
                .and_then(|i|image_sizes.get(i as usize).copied().flatten());
            mat["extras"] = json!({"cockpitTexture":asset, "stockSource":src});
            if let Some((w,h))=size {mat["extras"]["stockWidth"]=json!(w);mat["extras"]["stockHeight"]=json!(h);}
        }
    }
    let mut metadata = serde_json::to_vec(&doc)?;
    metadata.resize(metadata.len().next_multiple_of(4), b' ');
    bin.resize(bin.len().next_multiple_of(4), 0);
    let mut file = Vec::with_capacity(28 + metadata.len() + bin.len());
    file.extend(b"glTF");
    for n in [2, (28 + metadata.len() + bin.len()) as u32, metadata.len() as u32, 0x4e4f534a] {
        file.extend(n.to_le_bytes());
    }
    file.extend(metadata);
    file.extend((bin.len() as u32).to_le_bytes());
    file.extend(b"BIN\0");
    file.extend(bin);
    Ok(file)
}

pub fn preview(game: &Path, id: &str) -> Result<Vec<u8>> {
    if !valid_slug(id) { return Err("Select an aircraft first.".into()); }
    let game = game.canonicalize()?;
    let mut stems = vec![id.to_string(), id.replace('-', "_")];
    if let Some(model) = model_alias(&game, id) { stems.push(model); }
    stems.dedup();

    let mut descs = Vec::new();
    for dir in DIRS {
        let file = game.join(dir).join("dynModelDesc.bin");
        if !leaf(&file) || fs::metadata(&file)?.len() > 48 * 1024 * 1024 { continue; }
        let raw = fs::read(file)?;
        if let Ok(root) = blk::parse(&raw, None) { descs.push((raw, root)); }
    }
    let mut selected = None;
    for stem in &stems {
        let model = format!("{stem}_cockpit");
        let Some((raw, desc)) = descs.iter().find_map(|(raw, root)| {
            root.blocks.iter().find(|b| b.name == model).map(|d| (raw, d))
        }) else { continue; };
        for dir in DIRS {
            for rel in ["pkg_cockpits_aircrafts", "aircrafts", ""] {
                let pack = game.join(dir).join(rel).join(format!("{stem}.grp"));
                if !leaf(&pack) || fs::metadata(&pack)?.len() > 96 * 1024 * 1024 { continue; }
                let mapped = vehicle::map(&pack)?;
                let Ok(grp) = GrpPack::parse(&mapped) else { continue; };
                let Some(resource) = grp.find(&model, class_id::DYN_MODEL) else { continue; };
                if DynModel::parse(grp.data(resource)).is_ok() {
                    selected = Some((pack, model.clone(), raw, desc));
                    break;
                }
            }
            if selected.is_some() { break; }
        }
        if selected.is_some() { break; }
    }
    if selected.is_none() {
        // Some variants share a resource in a family pack with a completely different filename.
        // Match the exact resource ID, never a lookalike or a substring.
        let descriptors: Vec<_> = stems.iter().filter_map(|stem| {
            let model=format!("{stem}_cockpit");
            descs.iter().find_map(|(raw, root)| {
                root.blocks.iter().find(|b| b.name==model).map(|d| (model.clone(),raw,d))
            })
        }).collect();
        if !descriptors.is_empty() {
            'search: for d in DIRS {
                for sub in ["pkg_cockpits_aircrafts", "aircrafts", ""] {
                    let Ok(entries)=fs::read_dir(game.join(d).join(sub)) else{continue};
                    for p in entries.flatten().map(|e|e.path()) {
                        if p.extension().and_then(|s|s.to_str())!=Some("grp") || !leaf(&p) ||
                           !fs::metadata(&p).is_ok_and(|m|m.len()<=96*1024*1024) {continue;}
                        let Ok(bytes)=vehicle::map(&p) else{continue;};
                        let Ok(grp)=GrpPack::parse(&bytes) else{continue;};
                        for (model,raw,desc) in &descriptors {
                            if grp.find(model,class_id::DYN_MODEL).is_some() {
                                selected=Some((p.clone(),model.clone(),*raw,*desc));
                                break 'search;
                            }
                        }
                    }
                }
            }
        }
    }
    let (pack, model, raw, desc) = selected.ok_or(
        "No verified 3D cockpit is available for this aircraft from the Live installation. The existing Cockpit template button can still check for a stock DDS."
    )?;
    let paintable: HashSet<_> = crate::cockpit::resolved_names(&game,id).into_iter().collect();
    let wanted: HashSet<_> = desc.blocks.iter().filter(|b| b.name == "tex")
        .flat_map(|b| &b.params)
        .filter_map(|(_, v)| if let BValue::Str(s) = v { Some(texture_name(s)) } else { None })
        .collect();
    let mut ranks: HashMap<String, (bool, u32, Arc<Path>)> = HashMap::new();
    let game_packs = list_packs(&game);
    // Cockpit archives hold the interior textures. Prefer them and avoid indexing all vehicle skins.
    let (mut cockpit_packs, other_packs): (Vec<_>,Vec<_>) = game_packs.into_iter().partition(|p| {
        p.components().any(|c| c.as_os_str() == "pkg_cockpits" || c.as_os_str() == "pkg_cockpits_aircrafts") ||
        p.file_name().and_then(|n| n.to_str()).is_some_and(|n| n.contains("cockpit"))
    });
    // Fast path: aircraft-family packages first, otherwise search all installed cockpit archives.
    let families: Vec<_> = stems.iter().filter_map(|s| s.split(['-', '_']).next()).filter(|s| s.len() > 2).collect();
    cockpit_packs.sort_by_key(|p| !p.file_name().and_then(|n| n.to_str()).is_some_and(|n| families.iter().any(|f| n.contains(f))));
    let index = |ranks: &mut HashMap<String,(bool,u32,Arc<Path>)>,paths: Vec<PathBuf>, stock_only: bool| {
        for path in paths {
            if !leaf(&path) { continue; }
            let Ok(raw) = read_description(&path) else { continue; };
            let Ok(dxp) = DxpPack::parse(&raw) else { continue; };
            let patched = path.strip_prefix(&game).is_ok_and(|p| p.starts_with("patch"));
            for e in dxp.entries {
                if e.header.is_empty() { continue; }
                let key = e.name.split('*').next().unwrap_or(&e.name);
                let stock = texture_name(key);
                if !wanted.contains(stock) || (stock_only && !paintable.contains(stock)) { continue; }
                let size = u32::from(e.header.width) * u32::from(e.header.height);
                if ranks.get(key).is_none_or(|(p, n, _)| (patched, size) > (*p, *n)) {
                    ranks.insert(key.into(), (patched, size, Arc::from(path.as_path())));
                }
            }
        }
    };
    index(&mut ranks,cockpit_packs,false);
    // Some bombers store their exact interior atlas with the exterior aircraft resources.
    // Index only verified cockpit colour keys from those packs, never the exterior skin.
    if !ranks.keys().any(|key| paintable.contains(texture_name(key))) {
        index(&mut ranks,other_packs,true);
    }
    let textures: TextureIndex = ranks.into_iter().map(|(key, (_, _, path))| (key, path)).collect();
    let stage = tempfile::tempdir()?;
    let base = stage.path().join("content/base/res");
    fs::create_dir_all(&base)?;
    fs::write(base.join("dynModelDesc.bin"), raw)?;
    // wt-unpack's normal loader searches only the base descriptor. Provide the cockpit descriptor
    // in a private staging directory; never copy it over the game's base descriptor.
    let lib = vehicle::Library::with_index(stage.path(), Arc::new(textures))?;
    let v = lib.load(&pack, &model, 0)?;
    if v.meshes.is_empty() { return Err("The cockpit mesh has no visible surfaces.".into()); }
    let mut mapped = false;
    let stocks: Vec<_> = v.materials.iter().map(|m| {
        m.color_key.as_ref()
            .filter(|s| valid_slug(s) && paintable.contains(s.as_str()))
            .cloned()
            .inspect(|_| mapped = true)
    }).collect();
    if !mapped { return Err("The real mesh loaded, but no editable stock cockpit colour texture could be matched.".into()); }
    for m in &v.materials {
        if m.color_key.iter().chain(m.pbr_key.iter()).any(|s| !name_ok(s)) {
            return Err("A cockpit material has an unsupported asset name.".into());
        }
    }
    let out: PathBuf = stage.path().join("preview");
    wt_unpack::gltf::write(&v, &out)?;
    glb(&out.join(format!("{model}.gltf")), &stocks, &v.materials.iter().map(|m|m.color_key.clone()).collect::<Vec<_>>(), &model)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn oversized_preview_mask_uses_only_visible_pixel_colours() {
        let mut png=Vec::new();
        {
            let mut enc=png::Encoder::new(&mut png,2,1);
            enc.set_color(png::ColorType::Rgba);
            enc.set_depth(png::BitDepth::Eight);
            enc.write_header().unwrap().write_image_data(&[200,30,10,255,1,1,250,0]).unwrap();
        }
        assert_eq!(resize_preview_png(png.clone(),2).unwrap(),png);
        let reduced=resize_preview_png(png,1).unwrap();
        let mut rd=png::Decoder::new(std::io::Cursor::new(reduced)).read_info().unwrap();
        let mut out=vec![0;rd.output_buffer_size().unwrap()];
        let frame=rd.next_frame(&mut out).unwrap();
        assert_eq!((frame.width,frame.height),(1,1));
        assert_eq!(&out[..4],&[200,30,10,128]);
    }
}

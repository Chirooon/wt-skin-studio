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
    for img in doc["images"].as_array_mut().ok_or("Missing model images")? {
        let data = read(img["uri"].as_str().ok_or("Missing image name")?)?;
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
            mat["extras"] = json!({"cockpitTexture":asset, "stockSource":src});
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

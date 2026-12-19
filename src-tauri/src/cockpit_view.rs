//! Load the Live client's actual cockpit mesh, UVs and stock materials.
use crate::cockpit::{valid_slug, model_alias, read_description, list_packs, texture_name};
use serde_json::{json, Value};
use std::{collections::{HashMap, HashSet, VecDeque}, fs, io::{Read, Seek, Write}, path::{Path, PathBuf}, sync::{Arc, Mutex}, time::SystemTime};
use wt_formats::{dynmodel::DynModel, dxp::DxpPack, grp::{GrpPack, class_id}};
use wt_unpack::{blk::{self, Value as BValue}, vehicle::{self, TextureIndex}};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;

const DIRS: [&str; 4] = [
    "patch/content.hq/pkg_cockpits/res",
    "content.hq/pkg_cockpits/res",
    "patch/content/base/res",
    "content/base/res",
];

const CACHE_BUDGET: usize = 96 * 1024 * 1024;
type AssetStamp = Option<(u64, SystemTime)>;

struct CachedPreview {
    game: PathBuf,
    aircraft: String,
    sources: Vec<(PathBuf, AssetStamp)>,
    file: fs::File,
    len: usize,
}

static PREVIEWS: Mutex<VecDeque<CachedPreview>> = Mutex::new(VecDeque::new());
static PREVIEW_ENCODING: Mutex<()> = Mutex::new(());

fn asset_stamp(path: &Path) -> AssetStamp {
    let m = fs::symlink_metadata(path).ok()?;
    if !m.is_file() { return None; }
    Some((m.len(), m.modified().ok()?))
}

fn source_stamps(game: &Path) -> Vec<(PathBuf, AssetStamp)> {
    let mut sources: Vec<_> = ["warthunder.yup", "win64/aces.exe", "patch/aces.vromfs.bin", "aces.vromfs.bin"]
        .map(|p| game.join(p)).into_iter()
        .chain(DIRS.map(|d| game.join(d).join("dynModelDesc.bin")))
        .collect();
    sources.sort_unstable();
    sources.dedup();
    sources.into_iter().map(|p| {
        let stamp = asset_stamp(&p);
        (p, stamp)
    }).collect()
}

fn current_sources(sources: &[(PathBuf, AssetStamp)]) -> bool {
    sources.iter().all(|(p, stamp)| asset_stamp(p) == *stamp)
}

fn cached_preview(game: &Path, id: &str) -> Option<Vec<u8>> {
    let mut entries = PREVIEWS.lock().ok()?;
    let index = entries.iter().position(|e| e.game == game && e.aircraft == id)?;
    let mut entry = entries.remove(index)?;
    if !current_sources(&entry.sources) { return None; }
    let mut bytes = vec![0; entry.len];
    entry.file.rewind().ok()?;
    entry.file.read_exact(&mut bytes).ok()?;
    entries.push_back(entry);
    Some(bytes)
}

fn remember_preview(game: &Path, id: &str, sources: Vec<(PathBuf, AssetStamp)>, bytes: &[u8]) {
    if bytes.len() > CACHE_BUDGET || !current_sources(&sources) { return; }
    let mut file = match tempfile::tempfile() { Ok(file) => file, Err(_) => return };
    if file.write_all(bytes).is_err() { return; }
    let Ok(mut entries) = PREVIEWS.lock() else { return };
    entries.retain(|e| e.game != game || e.aircraft != id);
    while entries.len() >= 4 ||
        entries.iter().map(|e| e.len).sum::<usize>() + bytes.len() > CACHE_BUDGET {
        entries.pop_front();
    }
    entries.push_back(CachedPreview { game: game.to_owned(), aircraft: id.to_owned(), sources, file, len: bytes.len() });
}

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

fn encode_preview_image(image: &vehicle::Image) -> std::result::Result<Vec<u8>, png::EncodingError> {
    let mut bytes = Vec::new();
    let mut encoder = png::Encoder::new(&mut bytes, image.width, image.height);
    encoder.set_color(png::ColorType::Rgba);
    let mut writer = encoder.write_header()?;
    writer.write_image_data(&image.rgba)?;
    writer.finish()?;
    Ok(bytes)
}

fn direct_glb(v: &vehicle::Vehicle, stocks: &[Option<String>], model: &str) -> Result<Option<Vec<u8>>> {
    use vehicle::{Alpha,Image};
    let mut bin = Vec::new();
    let mut views = Vec::new();
    let mut accessors = Vec::new();
    let mut primitives = Vec::new();
    {
        let mut push = |data: Vec<u8>, target| {
            bin.resize(bin.len().next_multiple_of(4),0);
            views.push(json!({"buffer":0,"byteOffset":bin.len(),"byteLength":data.len(),"target":target}));
            bin.extend(data);
            views.len()-1
        };
        for m in &v.meshes {
            let (mut lo,mut hi)=([f32::MAX;3],[f32::MIN;3]);
            for p in &m.positions {
                for k in 0..3 {
                    lo[k]=lo[k].min(p[k]);
                    hi[k]=hi[k].max(p[k]);
                }
            }
            let floats=|values: &[[f32;3]]| values.iter().flatten().flat_map(|f| f.to_le_bytes()).collect();
            let position=push(floats(&m.positions),34962);
            let normal=push(floats(&m.normals),34962);
            let uv=push(m.uvs.iter().flatten().flat_map(|f| f.to_le_bytes()).collect(),34962);
            let indices=push(m.indices.iter().flat_map(|i| i.to_le_bytes()).collect(),34963);
            let start=accessors.len();
            let count=m.positions.len();
            accessors.extend([
                json!({"bufferView":position,"componentType":5126,"count":count,"type":"VEC3","min":lo,"max":hi}),
                json!({"bufferView":normal,"componentType":5126,"count":count,"type":"VEC3"}),
                json!({"bufferView":uv,"componentType":5126,"count":count,"type":"VEC2"}),
                json!({"bufferView":indices,"componentType":5125,"count":m.indices.len(),"type":"SCALAR"}),
            ]);
            primitives.push(json!({"attributes":{"POSITION":start,"NORMAL":start+1,"TEXCOORD_0":start+2},"indices":start+3,"material":m.material}));
        }
    }
    let mut images: Vec<(String,&Image)> = Vec::new();
    fn image_index<'a>(images: &mut Vec<(String,&'a Image)>, name:String, image:&'a Image) -> Result<usize>{
        if !name_ok(&name) {return Err("Invalid model asset name".into());}
        if let Some(i)=images.iter().position(|(existing,_)| *existing==name) {return Ok(i);}
        images.push((name,image));
        Ok(images.len()-1)
    }
    let mut materials = Vec::new();
    for (m,stock) in v.materials.iter().zip(stocks) {
        let mut pbr=json!({"metallicFactor":0.0,"roughnessFactor":0.85});
        let mut mat=json!({"name":m.name,"doubleSided":m.double_sided});
        let mut extras=json!({"cockpitTexture":stock,"stockSource":m.color_key});
        if let (Some(image),Some(name))=(&m.color,&m.color_key){
            let i=image_index(&mut images,format!("{name}.png"),image)?;
            pbr["baseColorTexture"]=json!({"index":i});
            extras["stockWidth"]=json!(images[i].1.width);
            extras["stockHeight"]=json!(images[i].1.height);
        }
        if let (Some(mr),Some(n),Some(name))=(&m.metal_rough,&m.normal,&m.pbr_key){
            pbr["metallicRoughnessTexture"]=json!({"index":image_index(&mut images,format!("{name}_metal_rough.png"),mr)?});
            pbr["metallicFactor"]=json!(1.0);
            pbr["roughnessFactor"]=json!(1.0);
            mat["normalTexture"]=json!({"index":image_index(&mut images,format!("{name}_normal.png"),n)?});
        }
        mat["pbrMetallicRoughness"]=pbr;
        match m.alpha {
            Alpha::Opaque=>{},
            Alpha::Mask(cutoff)=>{mat["alphaMode"]=json!("MASK");mat["alphaCutoff"]=json!(cutoff);},
            Alpha::Blend=>{mat["alphaMode"]=json!("BLEND");},
        }
        mat["extras"]=extras;
        materials.push(mat);
    }
    let cap=120usize*1024*1024;
    if bin.len()>cap || images.iter().map(|(name,_)|name.to_ascii_lowercase()).collect::<HashSet<_>>().len()!=images.len() {
        return Ok(None);
    }
    let mut predicted=bin.len();
    let _encoding=PREVIEW_ENCODING.lock().unwrap_or_else(|e|e.into_inner());
    let lanes=std::thread::available_parallelism().map_or(1,|n|n.get().min(3));
    let mut pngs=Vec::with_capacity(images.len());
    for block in images.chunks(lanes) {
        let files=std::thread::scope(|scope| {
            let (first,others)=block.split_first().expect("nonempty image group");
            let workers=others.iter().map(|(_,image)|scope.spawn(move ||encode_preview_image(image))).collect::<Vec<_>>();
            let mut out=Vec::with_capacity(block.len());
            out.push(encode_preview_image(first.1)?);
            for job in workers {out.push(job.join().map_err(|_|"Could not encode cockpit texture")??);}
            Ok::<_,Box<dyn std::error::Error>>(out)
        })?;
        for bytes in files {
            if bytes.len()>96*1024*1024 {return Err("Model asset too large".into());}
            predicted=predicted.saturating_add(bytes.len()).saturating_add(4);
            if predicted>cap {return Ok(None);}
            bin.resize(bin.len().next_multiple_of(4),0);
            pngs.push(json!({"bufferView":views.len(),"mimeType":"image/png"}));
            views.push(json!({"buffer":0,"byteOffset":bin.len(),"byteLength":bytes.len()}));
            bin.extend(bytes);
        }
    }
    let textures=(0..images.len()).map(|i|json!({"source":i,"sampler":0})).collect::<Vec<_>>();
    let doc=json!({
        "asset":{"version":"2.0","generator":"wt-unpack"},"scene":0,
        "scenes":[{"nodes":[0],"extras":{"stockCockpit":model}}],
        "nodes":[{"name":model,"mesh":0}],"meshes":[{"name":model,"primitives":primitives}],
        "materials":materials,"textures":textures,"images":pngs,
        "samplers":[{"wrapS":10497,"wrapT":10497}],"accessors":accessors,
        "bufferViews":views,"buffers":[{"byteLength":bin.len()}],
    });
    let mut metadata=serde_json::to_vec(&doc)?;
    metadata.resize(metadata.len().next_multiple_of(4),b' ');
    bin.resize(bin.len().next_multiple_of(4),0);
    let mut bytes=Vec::with_capacity(28+metadata.len()+bin.len());
    bytes.extend(b"glTF");
    for n in [2,(28+metadata.len()+bin.len()) as u32,metadata.len() as u32,0x4e4f534a] {
        bytes.extend(n.to_le_bytes());
    }
    bytes.extend(metadata);
    bytes.extend((bin.len() as u32).to_le_bytes());
    bytes.extend(b"BIN\0");
    bytes.extend(bin);
    Ok(Some(bytes))
}

pub fn preview(game: &Path, id: &str) -> Result<Vec<u8>> {
    if !valid_slug(id) { return Err("Select an aircraft first.".into()); }
    let game = game.canonicalize()?;
    if let Some(bytes) = cached_preview(&game, id) { return Ok(bytes); }
    let mut sources = source_stamps(&game);
    let base_stems = [id.to_owned(), id.replace('-', "_")];
    let direct_stems = &base_stems[..if base_stems[0] == base_stems[1] { 1 } else { 2 }];
    let alias = model_alias(&game, id);
    let mut stems = direct_stems.to_vec();
    if let Some(s) = alias.as_ref().filter(|s| !stems.contains(s)) { stems.push(s.clone()); }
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
    let names = |root: &blk::Block, stem: &str| {
        let key = format!("{stem}_cockpit");
        let names = crate::cockpit::material_body_names(root.blocks.iter().find(|b| b.name == key)?);
        (!names.is_empty()).then_some(names)
    };
    let eligible = || descs.iter().filter(|(raw, _)| raw.len() <= 32 * 1024 * 1024);
    let paintable: HashSet<_> = eligible()
        .find_map(|(_, root)| direct_stems.iter().find_map(|stem| names(root, stem)))
        .or_else(|| {
            let alias = alias.as_ref()?;
            eligible().find_map(|(_, root)| names(root, alias))
        })
        .unwrap_or_else(|| direct_stems.iter().flat_map(|s| [
            format!("{s}_cockpit_c"), format!("{s}_cockpit_body_c"), format!("cockpit_{s}_c"),
        ]).filter(|s| valid_slug(s)).collect())
        .into_iter().collect();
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
    let dependencies: HashSet<_> = std::iter::once(pack.as_path())
        .chain(ranks.values().map(|(_, _, p)| p.as_ref())).collect();
    sources.extend(dependencies.into_iter().map(|p| (p.to_owned(), asset_stamp(p))));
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
    if let Some(bytes)=direct_glb(&v,&stocks,&model)? {
        remember_preview(&game,id,sources,&bytes);
        return Ok(bytes);
    }
    let out: PathBuf = stage.path().join("preview");
    wt_unpack::gltf::write(&v, &out)?;
    let bytes = glb(&out.join(format!("{model}.gltf")), &stocks, &v.materials.iter().map(|m|m.color_key.clone()).collect::<Vec<_>>(), &model)?;
    remember_preview(&game, id, sources, &bytes);
    Ok(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cached_glb_matches_original_and_invalidates_changed_stock_assets() {
        let game = tempfile::tempdir().unwrap();
        let texture = game.path().join("stock.dxp.bin");
        fs::write(&texture, b"old").unwrap();
        let mut sources = source_stamps(game.path());
        sources.push((texture.clone(), asset_stamp(&texture)));
        let glb = b"glTF exact preview";
        remember_preview(game.path(), "f_test", sources, glb);
        assert_eq!(cached_preview(game.path(), "f_test").unwrap(), glb);
        assert_eq!(cached_preview(game.path(), "f_test").unwrap(), glb);
        fs::write(&texture, b"changed").unwrap();
        assert!(cached_preview(game.path(), "f_test").is_none());
    }

    #[test]
    fn in_memory_glb_matches_staged_mesh_material_and_png_bytes() {
        use vehicle::{Alpha,Image,Material,Mesh,Vehicle};
        let image = |value| Image { width:2, height:1, rgba:vec![value,11,52,128,88,123,238,255] };
        let material = |mode,color| Material {
            name:"panel".into(),color:Some(image(color)),metal_rough:Some(image(100)),normal:Some(image(127)),
            color_key:Some("panel_c".into()),pbr_key:Some("panel_n".into()),double_sided:true,alpha:mode,
        };
        let v = Vehicle { name:"sample_cockpit".into(), nodes:vec![], meshes:vec![Mesh{
            positions:vec![[0.,0.,0.],[1.,0.,0.],[0.,1.,0.]],normals:vec![[0.,0.,1.];3],
            uvs:vec![[0.,0.],[1.,0.],[0.,1.]],indices:vec![0,1,2],..Mesh::default()
        }], materials:vec![material(Alpha::Mask(0.5),100),material(Alpha::Blend,16)] };
        let stage=tempfile::tempdir().unwrap();
        wt_unpack::gltf::write(&v,stage.path()).unwrap();
        let stocks=[Some("panel_c".into()),None];
        let sources=v.materials.iter().map(|m|m.color_key.clone()).collect::<Vec<_>>();
        let staged=glb(&stage.path().join("sample_cockpit.gltf"),&stocks,&sources,&v.name).unwrap();
        let direct=direct_glb(&v,&stocks,&v.name).unwrap().unwrap();
        assert!(direct==staged,"in-memory GLB differs from the original staged file");
    }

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

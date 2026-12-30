//! Read-only aircraft previews. A single worker owns the resource index and a bounded
//! cache. The renderer gets one binary response with indexed geometry and RGBA maps.
use crate::{
    cockpit::{model_alias, texture_name, valid_slug},
    cockpit_merge,
};
use std::{
    collections::{HashMap, VecDeque},
    fs,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::SystemTime,
};
use wt_formats::{
    dxp::DxpPack,
    grp::{class_id, GrpPack},
};
use wt_unpack::{
    blk::{self, Block, Value},
    vehicle::{self, Library},
    vromfs::Vromfs,
};
type Result<T> = std::result::Result<T, String>;
type Stamp = Option<(SystemTime, u64)>;
type Pixels = (u32, u32, Vec<u8>);
const ROOTS: [&str; 2] = ["content/base/res", "patch/content/base/res"];
const MB: usize = 1024 * 1024;
const STOCK_ONLY: u32 = 1 << 31;
const PARTIAL_FALLBACK: u32 = 1 << 30;
static CACHE: Mutex<Option<Index>> = Mutex::new(None);
fn stamp(path: &Path) -> Stamp {
    let m = fs::symlink_metadata(path).ok()?;
    m.is_file().then_some((m.modified().ok()?, m.len()))
}
fn read(path: &Path) -> Option<Vec<u8>> {
    if stamp(path)?.1 > 64 * 1024 * 1024 {
        return None;
    }
    fs::read(path).ok()
}
fn stamps(game: &Path) -> Vec<Stamp> {
    ["aces.vromfs.bin", "patch/aces.vromfs.bin", "warthunder.yup"]
        .iter()
        .map(|s| stamp(&game.join(s)))
        .chain(ROOTS.into_iter().flat_map(|d| {
            ["grp_hdr.vromfs.bin", "dynModelDesc.bin"].map(|s| stamp(&game.join(d).join(s)))
        }))
        .collect()
}
// Generation numbers are local to this process. A viewer can keep the last
// response and request just the maps when switching paint on the same plane.
fn generation() -> u32 {
    static NEXT: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(1);
    NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
}
type PaintFiles = Vec<(String, PathBuf, Stamp)>;
struct Geometry {
    generation: u32,
    paint: Option<(u32, PaintFiles)>,
    slug: String,
    pack: PathBuf,
    version: Stamp,
    data: Vec<u8>,
    maps: Vec<String>,
}
struct Index {
    touched: std::time::Instant,
    game: PathBuf,
    versions: Vec<Stamp>,
    library: Library,
    packs: HashMap<String, PathBuf>,
    aliases: HashMap<String, String>,
    colors: HashMap<String, Vec<String>>,
    textures: HashMap<String, PathBuf>,
    models: VecDeque<Geometry>,
    images: VecDeque<(PathBuf, Stamp, Pixels)>,
}
fn colors(desc: &Block) -> Vec<String> {
    let names: Vec<_> = desc
        .blocks
        .iter()
        .filter(|b| b.name == "tex")
        .flat_map(|b| &b.params)
        .filter_map(|(_, v)| {
            if let Value::Str(n) = v {
                Some(texture_name(n))
            } else {
                None
            }
        })
        .collect();
    ["matR", "matS"]
        .into_iter()
        .filter_map(|key| desc.blocks.iter().find(|b| b.name == key))
        .flat_map(|b| &b.blocks)
        .map(|mat| {
            mat.params
                .iter()
                .find_map(|(k, v)| match (k.as_str(), v) {
                    ("t0", Value::Int(i)) => names.get(*i as usize).copied(),
                    _ => None,
                })
                .unwrap_or_default()
                .to_ascii_lowercase()
        })
        .collect()
}
fn header_models(raw: &[u8]) -> Vec<String> {
    // GRP header caches contain the name table but no resource payloads.
    let word = |i: usize| {
        raw.get(i..i + 4)
            .map(|b| u32::from_le_bytes(b.try_into().unwrap()) as usize)
            .unwrap_or(0)
    };
    let at = word(16);
    (0..word(20).min(65536))
        .filter_map(|i| {
            let p = word(at + i * 4);
            let s = raw
                .get(p..raw.len().min(p + 160))?
                .split(|&c| c == 0)
                .next()?;
            let id = std::str::from_utf8(s).ok()?.strip_suffix("_skeleton")?;
            valid_slug(id).then(|| id.to_owned())
        })
        .collect()
}
impl Index {
    fn new(game: &Path, versions: Vec<Stamp>) -> Result<Self> {
        let mut packs = HashMap::new();
        let mut textures = HashMap::new();
        let mut materials = HashMap::new();
        let library = std::thread::scope(|scope| {
            let task = scope.spawn(|| {
                Library::with_index(game, Arc::new(Default::default())).map_err(|e| e.to_string())
            });
            for root in ROOTS {
                let base = game.join(root);
                if let Some(raw) = read(&base.join("grp_hdr.vromfs.bin")) {
                    if let Ok(vfs) = Vromfs::parse(&raw) {
                        for f in &vfs.files {
                            let Some(rel) = f.name.strip_suffix("cache.bin") else {
                                continue;
                            };
                            if !rel.starts_with("aircrafts/")
                                || rel.contains("..")
                                || rel.contains(['\\', ':'])
                            {
                                continue;
                            }
                            let path = base.join(rel);
                            if rel.ends_with(".grp") {
                                for name in header_models(&f.data) {
                                    packs.insert(name, path.clone());
                                }
                            } else if rel.ends_with(".dxp.bin") {
                                if let Ok(dxp) = DxpPack::parse(&f.data) {
                                    for entry in dxp.entries {
                                        if entry.header.is_empty() {
                                            continue;
                                        }
                                        let name = entry.name.split('*').next().unwrap_or("");
                                        if !name.contains('$') {
                                            textures.insert(name.into(), path.clone());
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
                if let Some(raw) = read(&base.join("dynModelDesc.bin")) {
                    if let Ok(root) = blk::parse(&raw, None) {
                        for d in &root.blocks {
                            if packs.is_empty() || packs.contains_key(&d.name) {
                                materials.insert(d.name.clone(), colors(d));
                            }
                        }
                    }
                }
            }
            task.join().map_err(|_| "Aircraft material index failed.")?
        })?;
        Ok(Self {
            touched: std::time::Instant::now(),
            game: game.into(),
            versions,
            library,
            packs,
            aliases: HashMap::new(),
            colors: materials,
            textures,
            models: VecDeque::new(),
            images: VecDeque::new(),
        })
    }
    fn locate(&mut self, slug: &str) -> Result<(String, PathBuf)> {
        let mut names = vec![slug.to_owned(), slug.replace('-', "_")];
        // Shared variants are the exception. Avoid decoding every flight model
        // just to show one aircraft, and remember successful sibling lookups.
        if !names.iter().any(|id| self.packs.contains_key(id)) {
            if let Some(alias) = self
                .aliases
                .get(slug)
                .cloned()
                .or_else(|| model_alias(&self.game, slug))
            {
                self.aliases.insert(slug.to_owned(), alias.clone());
                names.insert(0, alias);
            }
        }
        for id in &names {
            if let Some(p) = self.packs.get(id).filter(|p| p.is_file()) {
                return Ok((id.clone(), p.clone()));
            }
        }
        // Older builds may lack the header catalog. Check exact resources only.
        if self.packs.is_empty() {
            for root in ROOTS.into_iter().rev() {
                let Ok(dir) = fs::read_dir(self.game.join(root).join("aircrafts")) else {
                    continue;
                };
                for path in dir
                    .flatten()
                    .map(|e| e.path())
                    .filter(|p| p.extension().is_some_and(|s| s == "grp"))
                {
                    let Ok(bytes) = vehicle::map(&path) else {
                        continue;
                    };
                    let Ok(grp) = GrpPack::parse(&bytes) else {
                        continue;
                    };
                    for id in &names {
                        if grp.find(id, class_id::DYN_MODEL).is_some() {
                            return Ok((id.clone(), path));
                        }
                    }
                }
            }
        }
        Err("No matching aircraft model in this installation.".into())
    }
    fn prepare(&mut self, slug: &str) -> Result<()> {
        if let Some(i) = self.models.iter().position(|g| g.slug == slug) {
            let hit = self.models.remove(i).unwrap();
            if stamp(&hit.pack) == hit.version {
                self.models.push_front(hit);
                return Ok(());
            }
        }
        let (model, pack) = self.locate(slug)?;
        let version = stamp(&pack);
        let v = self
            .library
            .load_geometry(&pack, &model, 0)
            .map_err(|_| "This aircraft model could not be decoded.")?;
        let colors = self
            .colors
            .get(&model)
            .ok_or("Missing aircraft material definitions.")?;
        let mut data = vec![0; 4];
        let mut maps = Vec::new();
        let mut count = 0u32;
        // Batch by material so hundreds of rig parts cost only a few draw calls.
        for (i, mat) in v.materials.iter().enumerate() {
            let name = &mat.name;
            let glass = name.contains("glass");
            let key = colors.get(i).cloned().unwrap_or_default();
            if [
                "fire",
                "flame",
                "null",
                "tracer",
                "propeller",
                "light_sprite",
            ]
            .iter()
            .any(|s| name.contains(s))
                || key.contains("propmask")
            {
                continue;
            }
            let meshes: Vec<_> = v
                .meshes
                .iter()
                .filter(|m| {
                    let Some(node) = v.nodes.get(m.node).map(|n| &n.name) else {
                        return false;
                    };
                    m.material == i
                        && !m.indices.is_empty()
                        && ![
                            "jet_flame",
                            "chute",
                            "parachute",
                            "prop_fast",
                            "prop_slow",
                            "pilot",
                            "gunfire",
                        ]
                        .iter()
                        .any(|s| node.starts_with(s))
                })
                .collect();
            if meshes.is_empty() {
                continue;
            }
            if meshes.iter().any(|m| {
                m.positions.len() != m.normals.len()
                    || m.positions.len() != m.uvs.len()
                    || m.indices.iter().any(|&i| i as usize >= m.positions.len())
            }) {
                return Err("Invalid aircraft mesh.".into());
            }
            let map = if glass || key.is_empty() {
                u32::MAX
            } else {
                if !maps.contains(&key) {
                    maps.push(key.clone())
                }
                maps.iter().position(|s| *s == key).unwrap() as u32
            };
            let vertices: usize = meshes.iter().map(|m| m.positions.len()).sum();
            let indices: usize = meshes.iter().map(|m| m.indices.len()).sum();
            if data.len() + vertices * 32 + indices * 4 > 36 * MB {
                return Err("Aircraft mesh exceeds preview limit.".into());
            }
            for n in [vertices as u32, indices as u32, map, glass as u32] {
                data.extend(n.to_le_bytes());
            }
            for m in &meshes {
                for ((p, n), uv) in m.positions.iter().zip(&m.normals).zip(&m.uvs) {
                    for x in p.iter().chain(n).chain(uv) {
                        data.extend(x.to_le_bytes())
                    }
                }
            }
            let mut start = 0u32;
            for m in &meshes {
                for index in &m.indices {
                    data.extend((start + index).to_le_bytes())
                }
                start += m.positions.len() as u32;
            }
            count += 1;
        }
        if count == 0 {
            return Err("No visible airframe surfaces.".into());
        }
        data[..4].copy_from_slice(&count.to_le_bytes());
        while self.models.len() >= 3
            || self.models.iter().map(|g| g.data.len()).sum::<usize>() + data.len() > 48 * MB
        {
            self.models.pop_back();
        }
        self.models.push_front(Geometry {
            generation: generation(),
            paint: None,
            slug: slug.into(),
            pack,
            version,
            data,
            maps,
        });
        Ok(())
    }
    fn stock(&self, key: &str) -> Option<Pixels> {
        let file = vehicle::map(self.textures.get(key)?).ok()?;
        let pack = DxpPack::parse(&file).ok()?;
        let i = pack
            .entries
            .iter()
            .position(|e| e.name.split('*').next() == Some(key) && !e.header.is_empty())?;
        let h = &pack.entries[i].header;
        if h.width.max(h.height) > 4096 {
            return None;
        }
        let image = pack.texture(i).ok()?;
        Some(shrink(
            (image.width(), image.height(), image.to_rgba().ok()?),
            512,
        ))
    }
    fn render(
        &mut self,
        paint: &cockpit_merge::ExteriorPaint,
        previous: Option<[u32; 2]>,
    ) -> Result<Vec<u8>> {
        let model = self.models.front().ok_or("No aircraft loaded.")?;
        let files = &paint.files;
        let mut sources: PaintFiles = files
            .iter()
            .map(|(key, path)| (key.clone(), path.clone(), stamp(path)))
            .collect();
        sources.push((String::new(),paint.definition.clone(),stamp(&paint.definition)));
        for key in &model.maps {
            if let Some(path) = self.textures.get(key) {
                sources.push((key.clone(), path.clone(), stamp(path)));
            }
        }
        let reuse = previous.is_some_and(|p| p[0] == model.generation);
        if reuse
            && model.paint.as_ref().is_some_and(|(serial, old)| {
                previous == Some([model.generation, *serial])
                    && old == &sources
                    && sources.iter().all(|s| s.2.is_some())
            })
        {
            return Ok(vec![0; 4]);
        }
        let serial = generation();
        let mut data = Vec::new();
        for n in [model.generation, serial, model.data.len() as u32] {
            data.extend(n.to_le_bytes());
        }
        if !reuse {
            data.extend_from_slice(&model.data);
        }

        let mut applied = false;
        let mut partial = false;
        let count_offset=data.len();
        data.extend((model.maps.len() as u32).to_le_bytes());
        for key in &model.maps {
            let mut custom=false;
            for (_, file) in files.iter().filter(|(k,_)|k==key) {
                let Some(version)=stamp(file) else { continue; };
                if let Some(i) = self.images.iter().position(|(p,s,_)|p==file && *s==Some(version)) {
                    let entry=self.images.remove(i).unwrap();
                    self.images.push_front(entry);
                    custom=true;
                    break;
                }
                let Ok(pixels)=cockpit_merge::exterior_pixels(file) else { continue; };
                let image=shrink(pixels,2048);
                while self.images.len() >= 10
                    || self.images.iter().map(|e|e.2.2.len()).sum::<usize>()+image.2.len()>48*MB {
                    self.images.pop_back();
                }
                self.images.push_front((file.clone(),Some(version),image));
                custom=true;
                break;
            }
            let stock;
            let pixels = if custom {
                applied=true;
                Some(&self.images.front().unwrap().2)
            } else {
                if paint.missing.iter().any(|k|k==key) || files.iter().any(|(k,_)|k==key) {
                    partial=true;
                }
                stock=self.stock(key);
                if stock.is_none(){partial=true;}
                stock.as_ref()
            };
            if let Some((w,h,bytes))=pixels {
                if data.len()+bytes.len()>96*MB {
                    return Err("Skin exceeds preview memory limit.".into());
                }
                data.extend(w.to_le_bytes());
                data.extend(h.to_le_bytes());
                data.extend(bytes);
            } else {
                data.extend([0;8]);
            }
        }
        let count=paint_count(model.maps.len(),applied,partial);
        data[count_offset..count_offset+4].copy_from_slice(&count.to_le_bytes());
        self.models.front_mut().unwrap().paint = Some((serial, sources));
        Ok(data)
    }
}
fn paint_count(count:usize,applied:bool,partial:bool)->u32 {
    count as u32 | if applied {0} else {STOCK_ONLY} | if partial {PARTIAL_FALLBACK} else {0}
}
fn shrink((w, h, rgba): Pixels, max: u32) -> Pixels {
    if w.max(h) <= max {
        return (w, h, rgba);
    }
    let (a, b) = ((w * max / w.max(h)).max(1), (h * max / w.max(h)).max(1));
    let mut out = Vec::with_capacity((a * b * 4) as usize);
    for y in 0..b {
        for x in 0..a {
            let i = (((y * h / b) * w + x * w / a) * 4) as usize;
            out.extend_from_slice(&rgba[i..i + 4]);
        }
    }
    (a, b, out)
}

pub fn preview(
    skins: &Path,
    slug: &str,
    folder: Option<&str>,
    previous: Option<[u32; 2]>,
) -> Result<Vec<u8>> {
    if !valid_slug(slug) {
        return Err("Invalid aircraft ID.".into());
    }
    let game = skins.parent().ok_or("Game folder unavailable.")?;
    let files = folder
        .map(|f| cockpit_merge::exterior_files(skins, f, slug))
        .transpose()?;
    let versions = stamps(game);
    let mut slot = CACHE.lock().unwrap_or_else(|e| e.into_inner());
    if slot
        .as_ref()
        .is_none_or(|i| i.game != game || i.versions != versions)
    {
        *slot = None;
        *slot = Some(Index::new(game, versions)?);
        static REAPER: std::sync::Once = std::sync::Once::new();
        REAPER.call_once(|| {
            std::thread::spawn(|| loop {
                std::thread::sleep(std::time::Duration::from_secs(30));
                let mut cache = CACHE.lock().unwrap_or_else(|e| e.into_inner());
                if cache
                    .as_ref()
                    .is_some_and(|index| index.touched.elapsed().as_secs() >= 90)
                {
                    *cache = None;
                }
            });
        });
    }
    let index = slot.as_mut().unwrap();
    index.touched = std::time::Instant::now();
    index.prepare(slug)?;
    if let Some(files) = files {
        index.render(&files, previous)
    } else {
        Ok(Vec::new())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn header_ignores_non_models_and_invalid_offsets() {
        let mut bytes = vec![0; 36];
        bytes[16] = 24;
        bytes[20] = 3;
        bytes[24] = 36;
        bytes[28] = 53;
        bytes[32] = 255;
        bytes.extend(b"fighter_skeleton\0pilot\0");
        assert_eq!(header_models(&bytes), ["fighter"]);
        assert!(header_models(&bytes[..22]).is_empty());
        assert!(header_models(&[255; 24]).is_empty());
    }
    #[test]
    fn preview_preserves_aspect_and_rgba_order() {
        let image = (4, 2, (0..32).collect());
        assert_eq!(shrink(image, 2), (2, 1, vec![0, 1, 2, 3, 8, 9, 10, 11]));
    }
    #[test]
    fn paint_count_preserves_texture_count_and_reports_stock_or_partial() {
        assert_eq!(paint_count(7,true,false),7);
        assert_eq!(paint_count(7,true,true),PARTIAL_FALLBACK|7);
        assert_eq!(paint_count(7,false,false),STOCK_ONLY|7);
        assert_eq!(paint_count(7,false,true),STOCK_ONLY|PARTIAL_FALLBACK|7);
    }
    #[test]
    #[ignore="requires local War Thunder installation"]
    fn real_airframe_partial_and_stock_only_are_renderable() {
        let game=PathBuf::from(std::env::var("WT_TEST_ROOT").unwrap());
        let mut index=Index::new(&game,stamps(&game)).unwrap();
        index.prepare("f-5c").unwrap();
        let keys=index.models.front().unwrap().maps.clone();
        assert!(keys.len()>1);
        let fixture=tempfile::tempdir().unwrap();
        let good=fixture.path().join("valid.tga");
        let bad=fixture.path().join("malformed.tga");
        let definition=fixture.path().join("preview.blk");
        let mut tga=vec![0;18];
        tga[2]=2;tga[12]=1;tga[14]=1;tga[16]=24;
        tga.extend([10,20,30]);
        fs::write(&good,&tga).unwrap();
        fs::write(&bad,b"not a texture").unwrap();
        fs::write(&definition,b"fixture definition").unwrap();
        let mut paint=cockpit_merge::ExteriorPaint{
            files:vec![(keys[0].clone(),bad),(keys[0].clone(),good.clone())],
            missing:vec![keys[1].clone()],
            definition,
        };
        let count=|packet:&[u8]| {
            let mesh=u32::from_le_bytes(packet[8..12].try_into().unwrap()) as usize;
            u32::from_le_bytes(packet[12+mesh..16+mesh].try_into().unwrap())
        };
        let first=index.render(&paint,None).unwrap();
        assert_eq!(count(&first)&STOCK_ONLY,0);
        assert_ne!(count(&first)&PARTIAL_FALLBACK,0);
        let prev=[u32::from_le_bytes(first[0..4].try_into().unwrap()),u32::from_le_bytes(first[4..8].try_into().unwrap())];
        assert_eq!(index.render(&paint,Some(prev)).unwrap(),vec![0;4]);
        paint.files=vec![("fixture_unmatched_normal_n".into(),good)];
        let stock=index.render(&paint,None).unwrap();
        assert_ne!(count(&stock)&STOCK_ONLY,0);
        assert_ne!(count(&stock)&PARTIAL_FALLBACK,0);
        assert_eq!(count(&stock)&!(STOCK_ONLY|PARTIAL_FALLBACK),keys.len() as u32);
    }
    #[test]
    fn preview_only_reads_declared_local_images() {
        let tmp = tempfile::tempdir().unwrap();
        let skins = tmp.path().join("UserSkins");
        let dir = skins.join("Paint");
        fs::create_dir_all(&dir).unwrap();
        fs::write(
            dir.join("plane.blk"),
            r#"
            replace_tex {from:t="Wings*" to:t="blue.tga"}
            replace_tex {from:t="tail*" to:t="../red.tga"}
            replace_tex {from:t="body_c*" to:t="missing_c.dds"}
            replace_tex {from:t="wing_n*" to:t="blue.tga"}
        "#,
        )
        .unwrap();
        let mut tga = vec![0; 18];
        tga[2] = 2;
        tga[12] = 1;
        tga[14] = 1;
        tga[16] = 24;
        tga.extend([255, 0, 0]);
        fs::write(dir.join("blue.tga"), &tga).unwrap();
        fs::write(skins.join("red.tga"), &tga).unwrap();
        let files = cockpit_merge::exterior_files(&skins, "Paint", "plane").unwrap();
        assert_eq!(files.files.len(), 2);
        assert_eq!(files.files[0].0, "wings");
        assert_eq!(files.missing,["body_c"]);
        assert_eq!(files.files[1].0,"wing_n");
        assert_eq!(
            cockpit_merge::exterior_pixels(&files.files[0].1).unwrap(),
            (1, 1, vec![0, 0, 255, 255])
        );
        assert!(cockpit_merge::exterior_files(&skins, "../Paint", "plane").is_err());
        assert!(preview(&skins, "../plane", None, None).is_err());
    }
}

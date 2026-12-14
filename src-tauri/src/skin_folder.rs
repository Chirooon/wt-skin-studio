use std::{fs,path::{Component,Path,PathBuf}};

fn regular_directory(path:&Path)->bool{
    fs::symlink_metadata(path).is_ok_and(|m|{
        #[cfg(windows)] {
            use std::os::windows::fs::MetadataExt;
            if m.file_attributes()&0x400!=0{return false;}
        }
        m.is_dir()&&!m.file_type().is_symlink()
    })
}

pub fn valid_name(name:&str)->bool{
    !name.is_empty()&&name.encode_utf16().count()<=255&&!name.starts_with('.')&&!name.ends_with(['.',' '])&&
    !name.chars().any(|c|c.is_control()||matches!(c,'/'|'\\'|':'|'<'|'>'|'?'|'*'|'"'|'|'))&&
    matches!(Path::new(name).components().next(),Some(Component::Normal(_)))
}

pub fn resolve(root:&Path,name:&str)->Result<PathBuf,String>{
    if !valid_name(name){return Err("Invalid skin folder name.".into());}
    if !regular_directory(root)||!root.file_name().is_some_and(|s|s.eq_ignore_ascii_case("UserSkins")){
        return Err("The selected UserSkins folder is missing or linked.".into());
    }
    let root=root.canonicalize().map_err(|e|e.to_string())?;
    let child=root.join(name);
    if !regular_directory(&child){return Err("The skin folder is missing or linked.".into());}
    let child=child.canonicalize().map_err(|e|e.to_string())?;
    if child.parent()!=Some(root.as_path()){return Err("The skin folder is outside UserSkins.".into());}
    Ok(child)
}

#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn only_a_real_direct_child_can_be_opened(){
        let sandbox=tempfile::tempdir().unwrap();
        let root=sandbox.path().join("UserSkins");
        let skin=root.join("Cockpit + Außen-Skin (2)");
        fs::create_dir_all(&skin).unwrap();
        fs::write(root.join("only-a-file"),b"x").unwrap();
        assert_eq!(resolve(&root,"Cockpit + Außen-Skin (2)").unwrap(),skin.canonicalize().unwrap());
        for name in ["","..",".stage","../UserSkins","nested/skin","nested\\skin","C:\\work","file:stream","only-a-file","missing","skin."]{
            assert!(resolve(&root,name).is_err(),"{name}");
        }
        assert!(resolve(sandbox.path(),"UserSkins").is_err());
    }
    #[cfg(unix)]
    #[test]
    fn linked_roots_and_children_are_rejected(){
        let sandbox=tempfile::tempdir().unwrap();
        let actual=sandbox.path().join("actual");fs::create_dir(&actual).unwrap();
        let root=sandbox.path().join("UserSkins");fs::create_dir(&root).unwrap();
        std::os::unix::fs::symlink(&actual,root.join("link")).unwrap();
        assert!(resolve(&root,"link").is_err());
        let next=actual.join("UserSkins");std::os::unix::fs::symlink(&root,&next).unwrap();
        assert!(resolve(&next,"link").is_err());
    }
}

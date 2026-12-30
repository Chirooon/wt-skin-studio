using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;
using System.IO;
using System.Reflection;
using System.Diagnostics;
using System.Threading;
using System.Security.Cryptography;
using System.Runtime.InteropServices;
using Microsoft.Win32;

internal sealed class InstallInfo {
    public string Folder, Version;
    public bool Exists;
    public static string DefaultFolder { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"TarmacWT"); } }
    public static InstallInfo Read() {
        var i=new InstallInfo { Folder=DefaultFolder,Version="",Exists=false };
        try {
            using(var h=RegistryKey.OpenBaseKey(RegistryHive.CurrentUser,RegistryView.Registry64))
            using(var k=h.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Uninstall\War Thunder Skin Studio")) {
                if(k==null) return i;
                string path=Convert.ToString(k.GetValue("InstallLocation","")).Trim('"');
                string ver=Convert.ToString(k.GetValue("DisplayVersion","")).Trim();
                if(String.IsNullOrEmpty(path)) {
                    using(var m=h.OpenSubKey(@"Software\wtskinstudio\War Thunder Skin Studio"))
                        if(m!=null) path=Convert.ToString(m.GetValue("","")).Trim('"');
                }
                if(!String.IsNullOrEmpty(path) && Path.IsPathRooted(path)) {
                    i.Folder=path; i.Version=ver; i.Exists=true;
                }
            }
        } catch { }
        return i;
    }
}
internal static class Engine {
    public static string Hash(Stream input) {
        using(var sha=SHA256.Create()) return BitConverter.ToString(sha.ComputeHash(input)).Replace("-","").ToLowerInvariant();
    }
    public static bool VerifyResource() {
        using(var s=Assembly.GetExecutingAssembly().GetManifestResourceStream("TarmacWT.Engine"))
            return s!=null && Hash(s)==BuildInfo.EngineHash;
    }
    public static string ValidatePath(string value) {
        if(String.IsNullOrWhiteSpace(value)||value.Contains("\"")||value.IndexOfAny(new[]{'\r','\n','\0'})>=0||!Path.IsPathRooted(value)) throw new ArgumentException("Choose a valid absolute installation folder.");
        string p=Path.GetFullPath(value.Trim()).TrimEnd(Path.DirectorySeparatorChar,Path.AltDirectorySeparatorChar);
        if(String.Equals(p,Path.GetPathRoot(p).TrimEnd('\\'),StringComparison.OrdinalIgnoreCase)) throw new ArgumentException("Choose a folder, not the root of a drive.");
        if(p.Length>230) throw new ArgumentException("Choose a shorter installation folder.");
        return p;
    }
    public static string ManualArguments(string folder,bool desktop) {
        // NSIS /D must be the final argument; spaces are deliberately not quoted.
        return "/S"+(desktop?"":" /NS")+" /D="+ValidatePath(folder);
    }
    public static string RawArgs() {
        string c=Environment.CommandLine.TrimStart();
        if(c.Length==0)return "";
        int n=c[0]=='"'?c.IndexOf('"',1)+1:c.IndexOf(' ');
        if(n<1||n>=c.Length)return "";
        return c.Substring(n).TrimStart();
    }
    public static bool HasFlag(string raw,string flag) {
        string before=raw;
        int d=raw.IndexOf(" /D=",StringComparison.OrdinalIgnoreCase);
        if(d>=0) before=raw.Substring(0,d);
        foreach(string a in before.Split(new[]{' ','\t'},StringSplitOptions.RemoveEmptyEntries))
            if(String.Equals(a,flag,StringComparison.OrdinalIgnoreCase)) return true;
        return false;
    }
    public static string SilentArguments(string raw) {
        return HasFlag(raw,"/S")?raw:"/S "+raw.TrimStart();
    }
    public static int Run(string raw) {
        string temp=Path.Combine(Path.GetTempPath(),"TarmacWT-setup-"+Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(temp);
        string file=Path.Combine(temp,"install-engine.exe");
        try {
            using(var s=Assembly.GetExecutingAssembly().GetManifestResourceStream("TarmacWT.Engine"))
            using(var outFile=new FileStream(file,FileMode.CreateNew,FileAccess.Write,FileShare.None)) {
                if(s==null)throw new IOException("Installer package is missing.");
                s.CopyTo(outFile);
            }
            using(var s=File.OpenRead(file)) if(Hash(s)!=BuildInfo.EngineHash)throw new IOException("Installer package integrity check failed.");
            using(var p=Process.Start(new ProcessStartInfo(file,raw){UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=temp})) {
                if(p==null)throw new IOException("Could not start the installation engine.");
                p.WaitForExit(); return p.ExitCode;
            }
        } finally {
            // Only our uniquely created file and empty temp directory, never user files.
            try { if(File.Exists(file)) File.Delete(file); if(Directory.Exists(temp)) Directory.Delete(temp,false); } catch { }
        }
    }
    public static bool InstalledCorrectly(string folder) {
        try {
            var current=InstallInfo.Read();
            if(!current.Exists||current.Version!=BuildInfo.Version||!String.Equals(ValidatePath(current.Folder),ValidatePath(folder),StringComparison.OrdinalIgnoreCase))return false;
            if(!File.Exists(Path.Combine(folder,"wt-backend.exe"))||!File.Exists(Path.Combine(folder,"uninstall.exe")))return false;
            using(var s=File.OpenRead(Path.Combine(folder,"wt-skin-studio.exe")))return Hash(s)==BuildInfo.AppHash;
        }catch{return false;}
    }
    public static bool Running(string folder) {
        foreach(var p in Process.GetProcessesByName("wt-skin-studio")) {
            using(p) {try {if(String.Equals(p.MainModule.FileName,Path.Combine(folder,"wt-skin-studio.exe"),StringComparison.OrdinalIgnoreCase))return true;}catch{return true;}}
        }
        return false;
    }
    public static int Uninstall(string folder) {
        folder=ValidatePath(folder);
        string un=Path.Combine(folder,"uninstall.exe");
        if(!File.Exists(un))throw new IOException("The installed uninstaller is missing.");
        // _?= runs the existing NSIS uninstaller in place; keep app data by default.
        using(var p=Process.Start(new ProcessStartInfo(un,"/S _?="+folder){UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=folder})) {
            p.WaitForExit();
            if(p.ExitCode==0 && !File.Exists(Path.Combine(folder,"wt-skin-studio.exe")) && !InstallInfo.Read().Exists) {
                try{File.Delete(un);Directory.Delete(folder,false);}catch{}
            }
            return p.ExitCode;
        }
    }
}
internal sealed class SoftButton:Button {
    bool hover,pressed;
    public SoftButton(){SetStyle(ControlStyles.UserPaint|ControlStyles.OptimizedDoubleBuffer|ControlStyles.AllPaintingInWmPaint,true);}
    protected override void OnMouseEnter(EventArgs e){hover=true;Invalidate();base.OnMouseEnter(e);}
    protected override void OnMouseLeave(EventArgs e){hover=false;pressed=false;Invalidate();base.OnMouseLeave(e);}
    protected override void OnMouseDown(MouseEventArgs e){pressed=true;Invalidate();base.OnMouseDown(e);}
    protected override void OnMouseUp(MouseEventArgs e){pressed=false;Invalidate();base.OnMouseUp(e);}
    protected override void OnGotFocus(EventArgs e){Invalidate();base.OnGotFocus(e);}
    protected override void OnLostFocus(EventArgs e){Invalidate();base.OnLostFocus(e);}
    protected override void OnEnabledChanged(EventArgs e){Invalidate();base.OnEnabledChanged(e);}
    protected override void OnPaint(PaintEventArgs e){
        var g=e.Graphics;g.Clear(Parent==null?BackColor:Parent.BackColor);g.SmoothingMode=SmoothingMode.AntiAlias;
        int radius=Math.Max(4,(int)(6*g.DpiX/96));float d=radius*2;
        using(var path=new GraphicsPath()){
            var r=new RectangleF(0.5f,0.5f,Width-1,Height-1);
            path.AddArc(r.X,r.Y,d,d,180,90);path.AddArc(r.Right-d,r.Y,d,d,270,90);
            path.AddArc(r.Right-d,r.Bottom-d,d,d,0,90);path.AddArc(r.X,r.Bottom-d,d,d,90,90);path.CloseFigure();
            Color fill=Enabled?(pressed?FlatAppearance.MouseDownBackColor:hover?FlatAppearance.MouseOverBackColor:BackColor):Color.FromArgb(42,45,40);
            using(var brush=new SolidBrush(fill))g.FillPath(brush,path);
            if(FlatAppearance.BorderSize>0||Focused)using(var pen=new Pen(Focused?Color.FromArgb(182,181,173):FlatAppearance.BorderColor,1))g.DrawPath(pen,path);
        }
        TextRenderer.DrawText(g,Text,Font,ClientRectangle,Enabled?ForeColor:Color.FromArgb(110,113,106),TextFormatFlags.NoPrefix|TextFormatFlags.SingleLine|TextFormatFlags.HorizontalCenter|TextFormatFlags.VerticalCenter|TextFormatFlags.EndEllipsis);
    }
}
internal sealed class MotionBar:Control {
    int pos; bool moving;
    readonly System.Windows.Forms.Timer timer;
    public MotionBar() {
        SetStyle(ControlStyles.UserPaint|ControlStyles.OptimizedDoubleBuffer|ControlStyles.AllPaintingInWmPaint,true);
        timer=new System.Windows.Forms.Timer {Interval=22};timer.Tick+=(s,e)=>{pos=(pos+5)%Math.Max(1,Width+120);Invalidate();};
    }
    public void Start(){moving=true;pos=112;timer.Start();Invalidate();}
    public void Stop(){moving=false;timer.Stop();Invalidate();}
    protected override void OnPaint(PaintEventArgs e) {
        e.Graphics.SmoothingMode=SmoothingMode.AntiAlias;
        using(var b=new SolidBrush(Color.FromArgb(60,63,56)))e.Graphics.FillRectangle(b,0,1,Width,Height-2);
        if(moving){int x=pos-112;using(var b=new SolidBrush(Color.FromArgb(243,239,229)))e.Graphics.FillRectangle(b,x,1,108,Height-2);}
    }
    protected override void Dispose(bool disposing){if(disposing)timer.Dispose();base.Dispose(disposing);}
}
internal sealed class SetupWindow:Form {
    static readonly Color Canvas=Color.FromArgb(23,25,23), PanelColor=Color.FromArgb(31,34,30), Ivory=Color.FromArgb(243,239,229), Muted=Color.FromArgb(182,181,173), Line=Color.FromArgb(62,65,58), Warn=Color.FromArgb(249,183,175);
    static readonly Color ButtonDark=Color.FromArgb(42,45,40);
    static readonly Color WhiteButton=Color.FromArgb(243,239,229);
    readonly InstallInfo installed;
    readonly bool preview;
    bool russian,busy,passive,removeConfirm,removing;
    string folder="", action="", lastError="";
    readonly string passiveArgs;
    Panel body, rail, title;
    Label titleText, description, foot, note, headerBrand, headerVersion;
    Button primary, second, close, lang, remove, browse;
    TextBox path;
    CheckBox shortcut,launch;
    MotionBar bar;
    readonly Image logo;
    readonly Font normal=new Font("Segoe UI",10.5f), small=new Font("Segoe UI",9f), medium=new Font("Segoe UI",10.5f,FontStyle.Bold), h1=new Font("Segoe UI",22f,FontStyle.Bold), brandFont=new Font("Segoe UI",16f,FontStyle.Bold);
    public int ExitStatus=0;
    [DllImport("user32.dll")] static extern bool ReleaseCapture();
    [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr h,int m,IntPtr w,IntPtr l);
    protected override bool ShowWithoutActivation {get{return preview;}}
    string L(string a,string b){return russian?b:a;}
    public SetupWindow(InstallInfo i,bool previewMode,string pass=null,string folderOverride=null) {
        installed=i;preview=previewMode;passiveArgs=pass;passive=pass!=null;
        russian=System.Globalization.CultureInfo.CurrentUICulture.TwoLetterISOLanguageName=="ru";
        folder=folderOverride??i.Folder;
        Text="TarmacWT Setup";Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);FormBorderStyle=FormBorderStyle.None;
        AutoScaleMode=AutoScaleMode.Dpi;AutoScaleDimensions=new SizeF(96,96);
        ClientSize=new Size(780,480);MinimumSize=Size;MaximumSize=Size;StartPosition=FormStartPosition.CenterScreen;
        BackColor=Canvas;ForeColor=Ivory;Font=normal;DoubleBuffered=true;KeyPreview=true;
        using(var s=Assembly.GetExecutingAssembly().GetManifestResourceStream("TarmacWT.Logo")) {using(var bitmap=Image.FromStream(s))logo=new Bitmap(bitmap);}
        BuildShell(); ShowStart();
        FormClosing+=(s,e)=>{if(busy&&!preview){e.Cancel=true;}};
        KeyDown+=(s,e)=>{if(e.KeyCode==Keys.Escape&&!busy)Close();};
        if(passive)Shown+=(s,e)=>BeginInstall(false);
    }
    void Drag(object sender,MouseEventArgs e){if(e.Button==MouseButtons.Left){ReleaseCapture();SendMessage(Handle,0xA1,(IntPtr)2,IntPtr.Zero);}}
    Label LabelAt(Control c,string text,int x,int y,int w,int h,Font f,Color color) {
        var l=new Label{Text=text,Location=new Point(x,y),Size=new Size(w,h),Font=f,ForeColor=color,BackColor=Color.Transparent,AutoEllipsis=false,UseMnemonic=false};
        c.Controls.Add(l); return l;
    }
    Button ButtonAt(Control c,string text,int x,int y,int w,int h,bool bright,EventHandler click) {
        var b=new SoftButton{Text=text,Location=new Point(x,y),Size=new Size(w,h),FlatStyle=FlatStyle.Flat,Font=medium,UseVisualStyleBackColor=false,BackColor=bright?WhiteButton:ButtonDark,ForeColor=bright?Canvas:Ivory,Cursor=Cursors.Hand};
        b.FlatAppearance.BorderSize=bright?0:1;b.FlatAppearance.BorderColor=Line;b.FlatAppearance.MouseOverBackColor=bright?Color.FromArgb(255,251,242):Color.FromArgb(54,58,51);b.FlatAppearance.MouseDownBackColor=bright?Color.FromArgb(220,215,203):Color.FromArgb(48,50,45);b.Click+=click;c.Controls.Add(b);return b;
    }
    void BuildShell() {
        Controls.Clear();
        title=new Panel{Location=new Point(1,1),Size=new Size(778,48),BackColor=Canvas};Controls.Add(title);title.MouseDown+=Drag;
        var mini=new PictureBox{Location=new Point(17,10),Size=new Size(28,28),Image=logo,SizeMode=PictureBoxSizeMode.Zoom};title.Controls.Add(mini);mini.MouseDown+=Drag;
        headerBrand=LabelAt(title,"TarmacWT",52,14,116,27,medium,Ivory);headerBrand.AutoSize=true;headerBrand.MouseDown+=Drag;
        headerVersion=LabelAt(title,L("Setup","Установка")+" · "+BuildInfo.Version,headerBrand.Right+16,15,220,23,small,Muted);headerVersion.AutoSize=true;headerVersion.MouseDown+=Drag;
        lang=ButtonAt(title,russian?"RU":"EN",665,9,47,29,false,(s,e)=>{russian=!russian;BuildShell();ShowStart();});
        close=ButtonAt(title,"×",721,9,43,29,false,(s,e)=>Close());close.AccessibleName=L("Close setup","Закрыть установщик");
        title.Paint+=(s,e)=>{using(var p=new Pen(Line))e.Graphics.DrawLine(p,0,title.Height-1,title.Width,title.Height-1);};
        rail=new Panel{Location=new Point(1,49),Size=new Size(228,430),BackColor=PanelColor};Controls.Add(rail);
        rail.Paint+=(s,e)=>{
            var g=e.Graphics;g.SmoothingMode=SmoothingMode.AntiAlias;
            using(var p=new Pen(Line))g.DrawLine(p,rail.Width-1,0,rail.Width-1,rail.Height);
            using(var b=new SolidBrush(Color.FromArgb(46,49,43)))g.FillPolygon(b,new[]{new Point(-36,428),new Point(95,296),new Point(257,296),new Point(126,428)});
            using(var b=new SolidBrush(Color.FromArgb(37,40,35)))g.FillPolygon(b,new[]{new Point(36,430),new Point(141,327),new Point(263,327),new Point(158,430)});
        };
        var mark=new PictureBox{Location=new Point(52,37),Size=new Size(124,124),Image=logo,SizeMode=PictureBoxSizeMode.Zoom};rail.Controls.Add(mark);
        LabelAt(rail,"TarmacWT",30,180,185,34,brandFont,Ivory);
        LabelAt(rail,L("Skins & cockpits\nfor War Thunder","Камуфляжи и кабины\nдля War Thunder"),30,217,180,53,normal,Muted);
        LabelAt(rail,L("Made by a player, for players.","Создано игроком для игроков."),30,397,190,28,small,Muted);
        body=new Panel{Location=new Point(230,49),Size=new Size(549,430),BackColor=Canvas};Controls.Add(body);
        body.Paint+=(s,e)=>{using(var p=new Pen(Line))e.Graphics.DrawLine(p,29,359,body.Width-29,359);};
        titleText=LabelAt(body,"",30,31,489,48,h1,Ivory);
        description=LabelAt(body,"",30,82,487,61,normal,Muted);
        note=LabelAt(body,"",30,268,489,80,small,Muted);
        primary=ButtonAt(body,"",360,376,158,39,true,(s,e)=>PrimaryClick());
        second=ButtonAt(body,L("Cancel","Отмена"),231,376,117,39,false,(s,e)=>{if(removeConfirm){ShowStart();}else Close();});
        foot=LabelAt(body,"",30,389,192,27,small,Muted);
        AcceptButton=primary;CancelButton=second;
        body.TabStop=false;rail.TabStop=false;
    }
    void ClearFields() {
        foreach(var c in new Control[]{path,shortcut,launch,browse,remove,bar})if(c!=null){body.Controls.Remove(c);c.Dispose();}
        path=null;shortcut=null;launch=null;browse=null;remove=null;bar=null;
        for(int i=body.Controls.Count-1;i>=0;i--){Control c=body.Controls[i];if((c.Tag as string)=="dynamic"){body.Controls.RemoveAt(i);c.Dispose();}} note.Location=new Point(30,268);note.Size=new Size(489,80);
        titleText.Text="";description.Text="";note.Text="";note.ForeColor=Muted;foot.Text="";primary.Visible=true;second.Visible=true;primary.Enabled=true;second.Enabled=true;second.Text=L("Cancel","Отмена");lang.Enabled=true;close.Enabled=true;
    }
    void DynLabel(string t,int x,int y,int w,int h,Font f,Color color){var l=LabelAt(body,t,x,y,w,h,f,color);l.Tag="dynamic";}
    void ShowStart() {
        ClearFields();removeConfirm=false;removing=false;
        bool repair=installed.Exists&&installed.Version==BuildInfo.Version;
        bool downgrade=false;Version oldVersion,newVersion;
        if(installed.Exists&&Version.TryParse(installed.Version,out oldVersion)&&Version.TryParse(BuildInfo.Version,out newVersion))downgrade=oldVersion>newVersion;
        action=installed.Exists?(repair?"repair":downgrade?"downgrade":"update"):"install";
        titleText.Text=action=="install"?L("Install TarmacWT","Установить TarmacWT"):action=="repair"?L("Manage TarmacWT","Управление TarmacWT"):action=="downgrade"?L("Install older version","Установить старую версию"):L("Update TarmacWT","Обновить TarmacWT");
        description.Text=action=="install"?L("Browse community skins, personalize your vehicles and keep everything organized.","Просматривайте камуфляжи сообщества и настраивайте технику. Выберите папку приложения."):action=="repair"?L("Reinstall application files without removing your settings or War Thunder skins.","Переустановите файлы приложения без удаления настроек и камуфляжей."):action=="downgrade"?L("A newer version is installed. Continuing will replace it with this version.","Установлена более новая версия. Продолжение заменит её этой версией."):L("This updates the app in place. Your skins and settings stay where they are.","Замените установленное приложение. Ваши настройки и камуфляжи сохранятся.");
        DynLabel(installed.Exists?L("Installed version","ТЕКУЩАЯ ВЕРСИЯ"):L("Installation folder","ПАПКА УСТАНОВКИ"),30,151,470,22,small,Muted);
        if(installed.Exists){
            DynLabel((String.IsNullOrWhiteSpace(installed.Version)?"Unknown":installed.Version)+"   →   "+BuildInfo.Version,30,176,470,32,medium,Ivory);
            DynLabel(folder,30,209,489,29,small,Muted);
            remove=ButtonAt(body,L("Uninstall…","Удалить…"),30,248,134,35,false,(s,e)=>ShowRemove());
            note.Text=L("Your skins in War Thunder's UserSkins folder will not be removed.","Камуфляжи в папке UserSkins не будут удалены.");note.Location=new Point(30,302);
        }else{
            path=new TextBox{Text=folder,Location=new Point(30,177),Size=new Size(375,32),Font=normal,BorderStyle=BorderStyle.FixedSingle,BackColor=ButtonDark,ForeColor=Ivory};body.Controls.Add(path);
            path.TextChanged+=(s,e)=>folder=path.Text;
            browse=ButtonAt(body,L("Browse","Обзор"),415,174,103,34,false,(s,e)=>{
                using(var d=new FolderBrowserDialog{Description=L("Choose the installation folder.","Выберите папку установки."),SelectedPath=Directory.Exists(folder)?folder:Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),ShowNewFolderButton=true})if(d.ShowDialog(this)==DialogResult.OK){folder=d.SelectedPath;path.Text=folder;}
            });
            shortcut=new CheckBox{Text=L("Create desktop and Start menu shortcuts","Создать ярлыки на рабочем столе и в меню Пуск"),Location=new Point(30,232),Size=new Size(480,30),Checked=true,ForeColor=Ivory,BackColor=Canvas,FlatStyle=FlatStyle.Flat,Font=normal};body.Controls.Add(shortcut);
            shortcut.FlatAppearance.CheckedBackColor=ButtonDark;
            note.Text=L("Installs for your Windows account. Game files and skins stay where they are.","Установка для вашей учётной записи Windows. Файлы игры и камуфляжи останутся на месте.");note.Location=new Point(30,290);
        }
        foot.Text="Windows · 64-bit";
        primary.Text=action=="install"?L("Install","Установить"):action=="repair"?L("Repair","Исправить"):action=="downgrade"?L("Downgrade","Понизить"):L("Update","Обновить");
    }
    void ShowRemove(){
        ClearFields();removeConfirm=true;action="remove";
        titleText.Text=L("Remove TarmacWT?","Удалить TarmacWT?");
        description.Text=L("This removes the installed application. Your War Thunder skins and settings will be kept.","Приложение будет удалено. Камуфляжи и настройки War Thunder сохранятся.");
        DynLabel(folder,30,155,489,54,normal,Muted);
        note.Location=new Point(30,268);note.Text=L("You can reinstall TarmacWT at any time.","Вы можете установить TarmacWT снова.");
        primary.Text=L("Uninstall","Удалить");second.Text=L("Back","Назад");
        primary.ForeColor=Canvas;
    }

    void PrimaryClick(){
        if(busy)return;
        if(action=="done"){if(launch!=null&&launch.Checked)try{Process.Start(new ProcessStartInfo(Path.Combine(folder,"wt-skin-studio.exe")){UseShellExecute=true,WorkingDirectory=folder});}catch{ } Close();return;}
        if(action=="removed"){Close();return;}
        if(action=="error"){lastError="";ShowStart();return;}
        BeginInstall(removeConfirm);
    }
    void ShowProgress(bool isRemove){
        ClearFields();
        titleText.Text=isRemove?L("Removing TarmacWT","Удаление TarmacWT"):L("Installing TarmacWT","Установка TarmacWT");
        description.Text=L("Please keep this window open while setup completes.","Не закрывайте это окно до завершения установки.");
        DynLabel(isRemove?L("Removing application files","Удаление файлов приложения"):L("Preparing and copying application files","Подготовка и копирование файлов приложения"),30,157,489,34,medium,Ivory);
        bar=new MotionBar{Location=new Point(30,206),Size=new Size(489,5)};body.Controls.Add(bar);bar.Start();
        note.Location=new Point(30,252);note.Text=L("Your settings and War Thunder skins are not part of this operation.","Настройки и камуфляжи War Thunder не изменяются.");
        primary.Visible=false;second.Visible=false;lang.Enabled=false;close.Enabled=false;foot.Text=L("Working…","ВЫПОЛНЯЕТСЯ…");
    }
    void ShowDone(bool wasRemove){
        ClearFields();action=wasRemove?"removed":"done";
        titleText.Text=wasRemove?L("TarmacWT removed","TarmacWT удалён"):L("You're all set.","Готово.");
        description.Text=wasRemove?L("The application has been removed. Your settings and skins were preserved.","Приложение удалено. Настройки и камуфляжи сохранены."):L("TarmacWT is ready to use. Version "+BuildInfo.Version+" is installed.","TarmacWT готов к использованию. Установлена версия "+BuildInfo.Version+".");
        DynLabel(wasRemove?L("Removed","УДАЛЕНО"):L("Installation complete","УСТАНОВКА ЗАВЕРШЕНА"),30,156,489,24,small,Muted);
        DynLabel(wasRemove?L("No game files were changed.","Файлы игры не изменены."):folder,30,187,489,54,normal,Ivory);
        if(!wasRemove){launch=new CheckBox{Text=L("Open TarmacWT","Открыть TarmacWT"),Location=new Point(30,263),Size=new Size(480,30),Checked=true,ForeColor=Ivory,BackColor=Canvas,FlatStyle=FlatStyle.Flat,Font=normal};body.Controls.Add(launch);}
        primary.Text=L("Finish","Готово");second.Visible=false;foot.Text=L("Done","ГОТОВО");
    }
    void ShowError(string error){
        ClearFields();action="error";lastError=error;ExitStatus=1;
        titleText.Text=L("Setup couldn't finish","Не удалось завершить установку");
        description.Text=L("Something went wrong. Check the message below and try again.","Установка не подтверждена. Проверьте сообщение ниже и попробуйте снова.");
        note.Location=new Point(30,160);note.Size=new Size(489,130);note.ForeColor=Warn;note.Text=error;
        primary.Text=L("Back","Назад");second.Text=L("Close","Закрыть");foot.Text=L("Setup stopped","УСТАНОВКА ОСТАНОВЛЕНА");
    }
    void BeginInstall(bool isRemove){
        if(busy)return;
        if(preview){busy=true;removing=isRemove;ShowProgress(isRemove);return;}
        bool makeShortcut=shortcut==null||shortcut.Checked;
        try{
            folder=Engine.ValidatePath(folder);
            if(!passive&&Engine.Running(folder)){note.ForeColor=Warn;note.Text=L("Please close TarmacWT before continuing. Then try again.","Закройте TarmacWT и попробуйте снова.");return;}
            if(!passive&&!installed.Exists&&Directory.Exists(folder)&&Directory.GetFileSystemEntries(folder).Length>0){note.ForeColor=Warn;note.Text=L("Choose an empty installation folder to avoid overwriting unrelated files.","Выберите пустую папку, чтобы не перезаписать другие файлы.");return;}
        }catch(Exception e){note.ForeColor=Warn;note.Text=e.Message;return;}
        busy=true;removing=isRemove;ShowProgress(isRemove);
        var worker=new Thread(()=>{
            string error=null;int code=1;
            try{
                if(isRemove){code=Engine.Uninstall(folder);if(code==0&&InstallInfo.Read().Exists)error=L("The application is still registered. Uninstall did not finish.","Приложение всё ещё зарегистрировано.");}
                else{
                    code=Engine.Run(passive?Engine.SilentArguments(passiveArgs):Engine.ManualArguments(folder,makeShortcut));
                    if(code==0&&!passive&&!Engine.InstalledCorrectly(folder))error=L("The installed files failed verification. Please try setup again.","Не удалось проверить установленные файлы. Попробуйте снова.");
                }
                if(code!=0)error=L("Installation engine returned exit code ","Код ошибки установщика: ")+code+".";
            }catch(Exception e){error=e.Message;}
            try{BeginInvoke((Action)(()=>{
                busy=false;if(bar!=null)bar.Stop();ExitStatus=error==null?0:(code==0?1:code);
                if(passive){if(error==null){Close();return;}ShowError(error);return;}
                if(error!=null)ShowError(error);else ShowDone(isRemove);
            }));}catch{}
        });worker.IsBackground=true;worker.Start();
    }
    protected override void OnPaint(PaintEventArgs e){base.OnPaint(e);using(var p=new Pen(Line))e.Graphics.DrawRectangle(p,0,0,ClientSize.Width-1,ClientSize.Height-1);}
    void CheckHeader(){
        if(headerBrand.Bounds.IntersectsWith(headerVersion.Bounds)||headerVersion.Right>=lang.Left)
            throw new Exception("Header controls overlap.");
        if(TextRenderer.MeasureText(headerVersion.Text,headerVersion.Font).Width>headerVersion.Width+3)
            throw new Exception("Version text would clip.");
    }
    public void TestControls(){
        StartPosition=FormStartPosition.Manual;Location=new Point(-32000,-32000);ShowInTaskbar=false;Show();Application.DoEvents();CheckHeader();
        if(installed.Exists){
            remove.PerformClick();
            if(!removeConfirm)throw new Exception("Uninstall confirmation did not open.");
            second.PerformClick();
            if(removeConfirm||action=="remove")throw new Exception("Back did not restore update page.");
        }else{
            path.Text=@"C:\Test Folder\TarmacWT";
            if(folder!=path.Text)throw new Exception("Folder input did not update.");
            shortcut.Checked=false;
        }
        lang.PerformClick();Application.DoEvents();CheckHeader();
        primary.PerformClick();
        if(!busy||bar==null||primary.Visible)throw new Exception("Install progress did not start or controls remained active.");
        busy=false;ShowDone(false);
        if(action!="done"||launch==null||!primary.Visible)throw new Exception("Completion state did not render.");
        ShowError("Fixture failure.");
        primary.PerformClick();
        if(action=="error"||busy)throw new Exception("Retry did not return to setup.");
        Hide();
    }
    // Render actual controls using WinForms DrawToBitmap, never touch any installed products.
    public void Snapshot(string directory,string state){
        russian=state.StartsWith("ru-");BuildShell();ShowStart();
        if(state=="progress")ShowProgress(false);
        else if(state=="complete")ShowDone(false);
        else if(state=="remove")ShowRemove();
        else if(state=="error")ShowError("The application is still running. Close it and retry setup.");
        StartPosition=FormStartPosition.Manual;Location=new Point(-32000,-32000);ShowInTaskbar=false;Show();Application.DoEvents();
        CheckHeader();
        using(var bmp=new Bitmap(ClientSize.Width,ClientSize.Height)){DrawToBitmap(bmp,new Rectangle(Point.Empty,ClientSize));bmp.Save(Path.Combine(directory,state+".png"),System.Drawing.Imaging.ImageFormat.Png);}
        if(bar!=null)bar.Stop();Hide();
    }
}
internal static class Program {
    [STAThread] static int Main(string[] args) {
        Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);
        if(args.Length==2&&args[0]=="--selftest"){
            try{
                string dest=Path.GetFullPath(args[1]);Directory.CreateDirectory(dest);
                if(!Engine.VerifyResource())throw new Exception("Embedded engine hash mismatch");
                if(Engine.SilentArguments("/P /UPDATE /R /D=C:\\Program Files\\TarmacWT")!="/S /P /UPDATE /R /D=C:\\Program Files\\TarmacWT")throw new Exception("Updater argument forwarding mismatch");
                if(Engine.ManualArguments(@"C:\Apps\Tarmac WT",false)!="/S /NS /D=C:\\Apps\\Tarmac WT")throw new Exception("Directory argument mismatch");
                bool rejected=false;try{Engine.ValidatePath(@"C:\");}catch{rejected=true;}if(!rejected)throw new Exception("Drive root not rejected");
                var newInstall=new InstallInfo{Folder=@"C:\Users\Player\AppData\Local\TarmacWT",Version="",Exists=false};
                var update=new InstallInfo{Folder=@"C:\Apps\TarmacWT",Version="4.5.0",Exists=true};
                var same=new InstallInfo{Folder=@"C:\Apps\TarmacWT",Version=BuildInfo.Version,Exists=true};
                using(var f=new SetupWindow(newInstall,true))f.Snapshot(dest,"install");
                using(var f=new SetupWindow(update,true))f.Snapshot(dest,"update");
                using(var f=new SetupWindow(same,true))f.Snapshot(dest,"repair");
                using(var f=new SetupWindow(update,true))f.Snapshot(dest,"progress");
                using(var f=new SetupWindow(update,true))f.Snapshot(dest,"complete");
                using(var f=new SetupWindow(update,true))f.Snapshot(dest,"remove");
                using(var f=new SetupWindow(update,true))f.Snapshot(dest,"error");
                using(var f=new SetupWindow(newInstall,true))f.Snapshot(dest,"ru-install");
                using(var f=new SetupWindow(update,true))f.Snapshot(dest,"ru-update");
                using(var f=new SetupWindow(newInstall,true))f.TestControls();
                using(var f=new SetupWindow(update,true))f.TestControls();
                File.WriteAllText(Path.Combine(dest,"selftest.txt"),"PASS: package integrity, command-line forwarding, path validation, nine actual UI states, header geometry, language switching, input, and mocked control transitions. No installation executed.");return 0;
            }catch(Exception e){try{File.WriteAllText(Path.Combine(args[1],"selftest.txt"),e.ToString());}catch{}return 1;}
        }
        string raw=Engine.RawArgs();
        if(Engine.HasFlag(raw,"/S")){try{return Engine.Run(raw);}catch{return 1;}}
        var existing=InstallInfo.Read();
        string folderOverride=null;
        if(raw.StartsWith("/D=",StringComparison.OrdinalIgnoreCase))folderOverride=raw.Substring(3).Trim('"');
        string pass=(String.IsNullOrWhiteSpace(raw)||folderOverride!=null)?null:raw;
        using(var f=new SetupWindow(existing,false,pass,folderOverride)){Application.Run(f);return f.ExitStatus;}
    }
}

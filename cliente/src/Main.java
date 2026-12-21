package app.asunanexus.cliente;
import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.*;
import android.widget.FrameLayout;
import android.app.AlertDialog;
import android.app.PendingIntent;
import android.content.pm.PackageInstaller;
import android.os.Build;
import android.widget.Toast;
import java.io.*;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
public class Main extends Activity {
 WebView web;
 ValueCallback<Uri[]> pending;
 final String origin="https://asunabot.com/cliente/";
 protected void onCreate(Bundle state){
  super.onCreate(state);
  FrameLayout frame=new FrameLayout(this);
  frame.setFitsSystemWindows(true);
  web=new WebView(this);
  frame.addView(web);
  setContentView(frame);
  WebSettings s=web.getSettings();
  s.setJavaScriptEnabled(true);
  web.getSettings().setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
  CookieManager.getInstance().setAcceptCookie(true);
  CookieManager.getInstance().setAcceptThirdPartyCookies(web,false);
  getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE);
  s.setAllowFileAccess(false);
  s.setAllowContentAccess(false);
  s.setBlockNetworkLoads(false);
  web.setWebViewClient(new WebViewClient(){
   public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest r){
    return true;
   }
   public WebResourceResponse shouldInterceptRequest(WebView w,WebResourceRequest r){
    String path=r.getUrl().toString().split("#",2)[0];
    if((path.equals(origin+"api")||path.equals(origin+"vincular")) && "POST".equals(r.getMethod()) && !r.isRedirect()) return null;
    try{
     if(path.equals(origin+"app.html"))return new WebResourceResponse("text/html","UTF-8",getAssets().open("app.html"));
     if(path.equals(origin+"paisaje.svg"))return new WebResourceResponse("image/svg+xml","UTF-8",getAssets().open("paisaje.svg"));
    }catch(IOException ignored){}
    return new WebResourceResponse("text/plain","UTF-8",new ByteArrayInputStream(new byte[0]));
   }
  });
  web.setWebChromeClient(new WebChromeClient(){
   public boolean onShowFileChooser(WebView w,ValueCallback<Uri[]> cb,FileChooserParams params){
    if(pending!=null)pending.onReceiveValue(null);
    pending=cb;
    try{startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*"),42);}
    catch(android.content.ActivityNotFoundException ex){pending=null;cb.onReceiveValue(null);}
    return true;
   }
  });
  web.loadUrl(origin+"app.html");
  buscarVersion();
 }
 // Actualización: solo desde nuestro dominio y con la huella publicada; Android exige además la misma firma.
 // La primera vez Android pide confirmar; en Android 12 o superior las siguientes pueden instalarse sin preguntar.
 static final String INSTALAR="app.asunanexus.cliente.INSTALAR";
 InputStream abrir(String archivo) throws IOException {
  HttpURLConnection c=(HttpURLConnection)new URL(origin+archivo).openConnection();
  c.setConnectTimeout(10000);c.setReadTimeout(20000);c.setUseCaches(false);c.setInstanceFollowRedirects(false);
  if(c.getResponseCode()!=200)throw new IOException();
  return c.getInputStream();
 }
 static byte[] leer(InputStream in,int max) throws IOException {
  try(InputStream i=in;ByteArrayOutputStream o=new ByteArrayOutputStream()){
   byte[] b=new byte[16384];int n;
   while((n=i.read(b))>0){o.write(b,0,n);if(o.size()>max)throw new IOException();}
   return o.toByteArray();
  }
 }
 void buscarVersion(){
  new Thread(()->{
   try{
    org.json.JSONObject v=new org.json.JSONObject(new String(leer(abrir("version.json"),4096),"UTF-8"));
    String huella=v.getString("sha256");
    if(v.getInt("codigo")<=getPackageManager().getPackageInfo(getPackageName(),0).versionCode||!huella.matches("[0-9a-f]{64}"))return;
    runOnUiThread(()->{
     if(isFinishing()||isDestroyed())return;
     new AlertDialog.Builder(this).setTitle("Hay una versión nueva").setMessage("Se instala encima de esta. No pierdes tu cuenta ni tus ajustes.")
      .setPositiveButton("Actualizar",(d,w)->actualizar(huella)).setNegativeButton("Después",null).show();
    });
   }catch(Exception ignored){}
  }).start();
 }
 void actualizar(String huella){
  Toast.makeText(this,"Descargando…",Toast.LENGTH_SHORT).show();
  new Thread(()->{
   try{
    byte[] apk=leer(abrir("Asuna.apk"),50000000);
    StringBuilder h=new StringBuilder();
    for(byte b:MessageDigest.getInstance("SHA-256").digest(apk))h.append(String.format("%02x",b));
    if(!huella.equals(h.toString()))throw new IOException();
    PackageInstaller pi=getPackageManager().getPackageInstaller();
    PackageInstaller.SessionParams p=new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
    p.setAppPackageName(getPackageName());
    if(Build.VERSION.SDK_INT>=31)p.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
    int id=pi.createSession(p);
    try(PackageInstaller.Session s=pi.openSession(id)){
     try(OutputStream o=s.openWrite("Asuna.apk",0,apk.length)){o.write(apk);s.fsync(o);}
     Intent i=new Intent(this,Main.class).setAction(INSTALAR).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
     int f=PendingIntent.FLAG_UPDATE_CURRENT|(Build.VERSION.SDK_INT>=31?PendingIntent.FLAG_MUTABLE:0);
     s.commit(PendingIntent.getActivity(this,id,i,f).getIntentSender());
    }
   }catch(Exception e){runOnUiThread(()->Toast.makeText(this,"No se pudo actualizar. Intenta más tarde.",Toast.LENGTH_LONG).show());}
  }).start();
 }
 protected void onNewIntent(Intent i){
  super.onNewIntent(i);
  if(!INSTALAR.equals(i.getAction()))return;
  int estado=i.getIntExtra(PackageInstaller.EXTRA_STATUS,PackageInstaller.STATUS_FAILURE);
  if(estado==PackageInstaller.STATUS_PENDING_USER_ACTION){
   Intent pedir=i.getParcelableExtra(Intent.EXTRA_INTENT);
   if(pedir!=null)startActivity(pedir);
  }else if(estado!=PackageInstaller.STATUS_SUCCESS&&estado!=PackageInstaller.STATUS_FAILURE_ABORTED)
   Toast.makeText(this,"No se pudo actualizar. Intenta más tarde.",Toast.LENGTH_LONG).show();
 }
 protected void onPause(){
  CookieManager.getInstance().flush();
  super.onPause();
 }
 protected void onActivityResult(int request,int result,Intent data){
  super.onActivityResult(request,result,data);
  if(request!=42||pending==null)return;
  Uri u=result==RESULT_OK&&data!=null?data.getData():null;
  String type=u!=null&&"content".equals(u.getScheme())?getContentResolver().getType(u):null;
  pending.onReceiveValue(type!=null&&type.startsWith("image/")?new Uri[]{u}:null);pending=null;
 }
 public void onBackPressed(){if(web.canGoBack())web.goBack();else finish();}
}

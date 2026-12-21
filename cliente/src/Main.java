package app.asunanexus.cliente;
import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.*;
import android.widget.FrameLayout;
import java.io.*;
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

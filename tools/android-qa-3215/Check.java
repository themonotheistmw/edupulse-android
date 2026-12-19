package org.edupulse.isolatedcheck;
import android.app.*;
import android.os.*;
import android.view.*;
import android.view.inputmethod.*;
import android.webkit.*;
import android.widget.*;
import android.util.Log;
import java.io.*;
public final class Check extends Activity {
 WebView w; int stage=0; boolean keyboard=false;
 StringBuilder results=new StringBuilder();
 void log(String s){Log.i("EDUQA",s);results.append(s+"\n");}
 public void onCreate(Bundle b){
   super.onCreate(b);
   w=new WebView(this);
   w.setWebViewClient(new WebViewClient(){
    public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){return true;}
    public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest r){
     String path=r.getUrl().getPath();
     if("app.invalid".equals(r.getUrl().getHost()) && path!=null && !path.contains(".."))
      try{return new WebResourceResponse(path.endsWith(".js")?"application/javascript":path.endsWith(".png")?"image/png":"text/html","UTF-8",getAssets().open(path.substring(1)));}catch(Exception e){}
     return new WebResourceResponse("text/plain","UTF-8",new ByteArrayInputStream(new byte[0]));
    }
   });
   w.setWebChromeClient(new WebChromeClient(){public boolean onConsoleMessage(ConsoleMessage m){
     if(m.messageLevel()==ConsoleMessage.MessageLevel.ERROR) Log.w("EDUQA","WEB "+m.lineNumber()+" "+m.message().substring(0,Math.min(m.message().length(),120)));
     return true;
   }});
   w.getSettings().setJavaScriptEnabled(true);w.getSettings().setDomStorageEnabled(true);
   w.getSettings().setAllowFileAccess(false);w.getSettings().setAllowContentAccess(false);
   w.getSettings().setBlockNetworkLoads(true);
   w.addJavascriptInterface(new Bridge(),"Lab");setContentView(w);w.requestFocus();
   log("START sdk="+Build.VERSION.SDK_INT+" heapMB="+(Runtime.getRuntime().maxMemory()/1048576));
   w.loadUrl("https://app.invalid/School/index.html");
 }
 public boolean dispatchTouchEvent(MotionEvent e){return true;}
 public void onBackPressed(){}
 public class Bridge{
   @JavascriptInterface public void focus(){runOnUiThread(()->{
     w.requestFocus();((InputMethodManager)getSystemService(INPUT_METHOD_SERVICE)).showSoftInput(w,0);
   });}
   @JavascriptInterface public void hide(){runOnUiThread(()->{
     if(Build.VERSION.SDK_INT>=30 && w.getRootWindowInsets()!=null) keyboard=w.getRootWindowInsets().isVisible(WindowInsets.Type.ime());
     log("IME visible="+keyboard);
     ((InputMethodManager)getSystemService(INPUT_METHOD_SERVICE)).hideSoftInputFromWindow(w.getWindowToken(),0);
   });}
   @JavascriptInterface public void note(String value){runOnUiThread(()->log(value));}
   @JavascriptInterface public void done(String value){runOnUiThread(()->{
    log(value);
    if(++stage==1)w.postDelayed(()->w.loadUrl("https://app.invalid/Founder/index.html"),150);
    else {log("END sdk="+Build.VERSION.SDK_INT+" heapUsedMB="+((Runtime.getRuntime().totalMemory()-Runtime.getRuntime().freeMemory())/1048576));
     TextView v=new TextView(Check.this);v.setPadding(40,110,40,20);v.setTextSize(16);v.setText(results.toString());setContentView(v);w.destroy();}
   });}
 }
}

// Synthetic test fixture; no MCP protocol, network, cloud account or real key.
using System;
using System.IO;
using System.Diagnostics;
using System.Threading;
using System.Net;
using System.Net.Sockets;
class FixtureTunnel {
 static int Main(string[] args) {
  if(args.Length==1&&args[0]=="--descendant"){Thread.Sleep(Timeout.Infinite);return 0;}
  if(args.Length!=5 || args[1]!="--profile-dir" || args[3]!="--profile" || args[4]!="mogup-dot-private") return 2;
  if(Environment.GetEnvironmentVariable("CONTROL_PLANE_API_KEY")!="sk-fixture-"+new string('z',40) ||
     Environment.GetEnvironmentVariable("MOGUP_V3_DEVICE_TOKEN")!="fixture_"+new string('x',40)) return 3;
  if(args[0]=="doctor"){Thread.Sleep(300);return 0;}
  if(args[0]!="run")return 4;
  var listener=new TcpListener(IPAddress.Loopback,0);listener.Start();
  var psi=new ProcessStartInfo(Process.GetCurrentProcess().MainModule.FileName,"--descendant");psi.UseShellExecute=false;psi.CreateNoWindow=true;
  var descendant=Process.Start(psi);
  File.WriteAllText(Path.Combine(args[2],"fixture-child.pid"),Process.GetCurrentProcess().Id.ToString()+","+descendant.Id.ToString()+","+((IPEndPoint)listener.LocalEndpoint).Port.ToString());
  Thread.Sleep(Timeout.Infinite);
  return 0;
 }
}

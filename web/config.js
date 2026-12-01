// Public Supabase settings for the browser.
//
// Both values are PUBLIC by design: the anon key only identifies the project.
// Every read is filtered by Row Level Security and every write goes through an
// api.* function, so this key grants nothing on its own.
//
// NEVER put the service_role key (or any other secret) in this file.
//
// Fill these in from Supabase dashboard → Project Settings → API.
// While they are empty the site shows a "not connected yet" screen.
window.KITAB_CONFIG = {
  supabaseUrl: 'https://bmwvojumtvfrasimzfnc.supabase.co',      // e.g. https://<project-ref>.supabase.co
  supabaseAnonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJtd3ZvanVtdHZmcmFzaW16Zm5jIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYxMzY2NDUsImV4cCI6MjExMTcxMjY0NX0.QuvjGjOWyceXColwGWA-4OslJS5sM1dXQDOnv9WOPYc',  // the "anon" / "publishable" key
};

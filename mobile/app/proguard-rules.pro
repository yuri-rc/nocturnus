# Gson & Generics
-keepattributes Signature
-keepattributes *Annotation*
-keepattributes EnclosingMethod
-keepattributes InnerClasses

# Preservar DTOs/Models serializados via Gson e Retrofit
-keep class com.nocturnus.app.data.model.** { *; }
-keep class com.nocturnus.app.data.api.BatchTracksRequest { *; }
-keep class com.nocturnus.app.data.api.AutoplayRequest { *; }
-keep class com.nocturnus.app.data.api.NocturnusApiService { *; }

# Retrofit / OkHttp
-dontwarn okhttp3.**
-dontwarn okio.**
-dontwarn retrofit2.**

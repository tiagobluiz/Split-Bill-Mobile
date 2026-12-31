Pod::Spec.new do |s|
  s.name = 'BackupFolder'
  s.version = '1.0.0'
  s.summary = 'System folder access for Split Bill backups'
  s.description = s.summary
  s.license = 'AGPL-3.0-only'
  s.author = 'Split Bill'
  s.homepage = 'https://github.com/tiagobluiz/Split-Bill-Mobile'
  s.source = { :git => 'https://github.com/tiagobluiz/Split-Bill-Mobile.git' }
  s.platform = :ios, '15.1'
  s.swift_version = '5.9'
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.swift'
end

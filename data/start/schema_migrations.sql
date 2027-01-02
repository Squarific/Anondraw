-- Migration tracking baseline for fresh databases.
-- Fresh databases from data/start/database.sql + data/start/siteplugins.sql already have the final schema,
-- so record every current migration as applied. Existing databases should use runMigrations.js --baseline once.
CREATE TABLE IF NOT EXISTS schema_migrations (
    filename VARCHAR(255) NOT NULL,
    checksum CHAR(64) NOT NULL,
    applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (filename)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO schema_migrations (filename, checksum) VALUES
    ('20261224_add_favorites_public.sql', '7d32cdecdab13807f737e7544163fa173292687d1fee55cc84940c54e1fcfec3'),
    ('20261224_add_regions_created.sql', '10856ef466767680f83efa70110f07044579adc0c7d2506a47c35383a0f25fba'),
    ('20261226_add_feed_features.sql', '3c835d16c3b0d3a46322289bdccc93817b52a32768d3acbb0d03fbeb225dd26e'),
    ('20261226_add_region_metadata_history.sql', '9d17392a9d8886db8a9f5bebe05e497e5bb400562fdd91a13acd7929afc50e7d'),
    ('20261226_contest_automation.sql', 'ea75b41df01870f71d6531e467930b23409b08afeabdc19e256036f12dad4063'),
    ('20261226_contest_member_userid.sql', '022ab6dcf1b982a8f8063386d1b145e1d75673fc846cee6ee6b2fa7a9b8107a7'),
    ('20261226_schema_constraints.sql', '5c639b8655cc21ab5524052eb4976b9ccb7451efd5b2887dcd2c8e14692f1692'),
    ('20261228_friend_requests.sql', 'dda1737cb846d5b050cffc83043ac587e7bcfd220d5d7b0af34c718ef2ce8ecb'),
    ('20261228_user_roles_and_emotes.sql', '6092f9d287b5827dd510878940f6d209c73c92489371f2fbaafa35f6e4d55c7f'),
    ('20261230_drop_version_source.sql', '0a766a8f1d7f832019652400c1c407132b4edc577ee2b6de66059ca156c39d70'),
    ('20261231_discord_activity_state.sql', '79901d8cc507fb75c45c263ad1551a1030141e288640b556086829a40bf4c9b7'),
    ('20261231_plugin_images.sql', 'e8594225e8d96d50fc9c6e95068aa543771e5af41c8ba21fc441cf881b99ecbd'),
    ('20261231_plugin_store_metadata.sql', 'f55188e2871ebd868add5c35a637f1e4e2118a5b7dbdb942a53ebab86a9ebac4'),
    ('20261231_plugin_upvotes.sql', 'e9ce25e45b0dff90a61edaa71b9a84a13246951b2b16f904ce8fafd17268b953'),
    ('20261231_room_chat_messages.sql', '51e51070a49f7466ffaab3f77dbe6a1b34b4d6ab9febeea04ac3094830c65734'),
    ('20270101_analytics_daily.sql', 'ca18cea0b17d3b1955be490dc34eff4ad3b6b3de66d29f6bdac072359ac4aec3'),
    ('20270101_ban_evidence_appeals.sql', '78928525bf7b3449bc544688b30f1fe194ac12a801a4b6ece250118a271ba2cf'),
    ('20270101_capacity_bypass.sql', 'fb3d7dd2af7b8455392be5ecd045ef9b4ed25621b3bc236a5f89684c3a064942'),
    ('20270101_discord_account_links.sql', 'dcc60fccdd2ae798774b6483d1b3aa4b251e6b3be631e0546db6ab4732bb25b5'),
    ('20270101_discord_activity_message.sql', '504f5ee88bcbb1de86e6cf716b7751c5a206cdcdc03706b96103fd9b88ee5eb9'),
    ('20270101_discord_profile_badge.sql', 'e31756a158e467513c6bef6522f50a897d55878976f9d2ecadf7f0d2bfa34822'),
    ('20270101_discord_event_state.sql', 'cbf8abf28e984921c0c899382110b1cba918105385ba261122abfc4762865240'),
    ('20270101_feedback_posts.sql', '2d5861d8ee2e28ad0b0f3e889ff0dad05d4eec97dd6410b85bdc39a37d189089'),
    ('20270101_imagepost_reports.sql', '3608bca8cadfdfd452d352c89fffd1cb2edd8868fefbda033b799681fefc8af2'),
    ('20270101_imagepost_search_visibility.sql', 'dc7f0e71b86807288bc385e86449a3469d42c128ff0d6278ef501211b7712ff9'),
    ('20270101_harden_auth_tokens.sql', 'd53e1a10d69bed70c5c95e2eaab460a00e7aac27ac3cb1c7ad524fe1b8931603'),
    ('20270101_widen_user_pass.sql', 'a403132e31f25aeabda3f746f2f947c036c46d79ee19da8f09bee1b2d60fe55e'),
    ('20270101_admin_settings_audit.sql', 'f43b80cd70be061e37b7b7b52cf0e71269f9dfda050408bc5d7cf5b4630beb38'),
    ('20270101_realtime_registry.sql', '2d9b24af39e72c5b32cd73522b4c27e28e240cf2cda65b6b3e287e1a441551f7'),
    ('20270101_user_sessions.sql', '891f2d35a4320762d3b7ce5c987aebc49c0257ac02cf5a041b1b5597f9f29f1e'),
    ('20270101_user_sessions_remember.sql', 'f9548b6d626140cb9a21352744834d1e15179af78e7167a30731bd94008379ef'),
    ('20270101_message_presence.sql', 'aedc9eeabfb10a85709d1c738e42731308e56dfd7e1d280d2ac5615a3b35c4df'),
    ('20270102_social_features_378.sql', '04ef0c6d8edf5499bb33eba822d401e6e6dd590787c98ee641a1a8d9637f0606');